#include <android/log.h>
#include <android/native_window_jni.h>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <dlfcn.h>
#include <jni.h>
#include <mutex>
#include <node_api.h>
#include <stdexcept>
#include <string>
#include <thread>
#include <unistd.h>
#include <vector>
#define LOG(...) __android_log_print(ANDROID_LOG_INFO, "EchoLab", __VA_ARGS__)
namespace node {
int Start(int, char **);
}
static std::mutex gate;
static ANativeWindow *window = nullptr;
static bool running = false;
static int width = 0, height = 0;
static std::vector<float> events;
static unsigned generation = 0;
static std::atomic<int> action{0};
static std::atomic<bool> ready{false};
extern "C" JNIEXPORT jint JNICALL Java_dev_wfe_LabActivity_nextAction(JNIEnv *, jclass) {
  int a = action.exchange(0);
  return a ? a : ready ? 1 : 0;
}
#define JNI(name) extern "C" JNIEXPORT void JNICALL Java_dev_wfe_LabActivity_##name
JNI(surface)(JNIEnv *env, jclass, jobject s, jint w, jint h) {
  std::lock_guard<std::mutex> l(gate);
  if (window)
    ANativeWindow_release(window);
  window = s ? ANativeWindow_fromSurface(env, s) : nullptr;
  width = w;
  height = h;
  generation++;
}
JNI(event)(JNIEnv *, jclass, jint a, jint id, jfloat x, jfloat y) {
  std::lock_guard<std::mutex> l(gate);
  if (events.size() < 4096)
    events.insert(events.end(), {float(a), float(id), x, y});
}
JNI(active)(JNIEnv *, jclass, jboolean on) {
  std::lock_guard<std::mutex> l(gate);
  running = on;
  if (!on) {
    events.clear();
    events.insert(events.end(), {5, 0, 0, 0});
  }
}
JNI(run)(JNIEnv *env, jclass, jstring dir, jstring libs) {
  auto path = env->GetStringUTFChars(dir, nullptr), lib = env->GetStringUTFChars(libs, nullptr);
  chdir(path);
  setenv("HOME", path, 1);
  setenv("TMPDIR", path, 1);
  setenv("ECHO_LIB", lib, 1);
  env->ReleaseStringUTFChars(dir, path);
  env->ReleaseStringUTFChars(libs, lib);
  int pipes[2];
  pipe(pipes);
  dup2(pipes[1], 1);
  dup2(pipes[1], 2);
  close(pipes[1]);
  std::thread([fd = pipes[0]]() {
    char buf[2000];
    int n;
    while ((n = read(fd, buf, sizeof(buf) - 1)) > 0) {
      buf[n] = 0;
      LOG("%s", buf);
    }
  }).detach();

  static char args[] = "node\0game.cjs";
  char *argv[] = {args, args + 5, nullptr};
  LOG("Starting V8 %s", getenv("HOME"));
  int status = node::Start(2, argv);
  action = 4;
  LOG("Node exited %d", status);
}
static napi_value poll(napi_env env, napi_callback_info) {
  std::lock_guard<std::mutex> l(gate);
  napi_value result;
  void *data;
  napi_create_buffer(env, (events.size() + 4) * 4, &data, &result);
  auto p = (float *)data;
  p[0] = width;
  p[1] = height;
  p[2] = running;
  p[3] = generation;
  if (!events.empty())
    memcpy(p + 4, events.data(), events.size() * 4);
  events.clear();
  return result;
}
#include "vulkan.hpp"
#include <aaudio/AAudio.h>
struct Audio {
  AAudioStream *stream = nullptr;
  float samples[8192]{};
  std::atomic<unsigned> head{0}, tail{0};
  static aaudio_data_callback_result_t play(AAudioStream *, void *user, void *output, int32_t frames) {
    auto &a = *(Audio *)user;
    auto r = a.tail.load(), end = a.head.load();
    for (int i = 0; i < frames * 2; i++)
      ((float *)output)[i] = r != end ? a.samples[r++ % 8192] : 0;
    a.tail.store(r);
    return AAUDIO_CALLBACK_RESULT_CONTINUE;
  }
  Audio() {
    AAudioStreamBuilder *b = nullptr;
    if (AAudio_createStreamBuilder(&b) != AAUDIO_OK)
      return;
    AAudioStreamBuilder_setSampleRate(b, 24000);
    AAudioStreamBuilder_setChannelCount(b, 2);
    AAudioStreamBuilder_setFormat(b, AAUDIO_FORMAT_PCM_FLOAT);
    AAudioStreamBuilder_setUsage(b, AAUDIO_USAGE_GAME);
    AAudioStreamBuilder_setDataCallback(b, play, this);
    auto result = AAudioStreamBuilder_openStream(b, &stream);
    AAudioStreamBuilder_delete(b);
    if (result == AAUDIO_OK)
      result = AAudioStream_requestStart(stream);
    LOG("AAudio %d", result);
  }
};
static Graphics *gpu = nullptr;
enum Op { UPLOAD = 1, GEOMETRY, DRAW, AUDIO, ACTION };
static napi_value invoke(napi_env env, napi_callback_info info) {
  size_t n = 4;
  napi_value args[4], result;
  void *tag;
  napi_get_cb_info(env, info, &n, args, nullptr, &tag);
  size_t lengths[4] = {};
  void *ptr[4] = {};
  unsigned value[4] = {};
  for (size_t i = 0; i < n; i++) {
    napi_valuetype type;
    napi_typeof(env, args[i], &type);
    if (type == napi_number)
      napi_get_value_uint32(env, args[i], &value[i]);
    else
      napi_get_buffer_info(env, args[i], &ptr[i], &lengths[i]);
  }
  try {
    if ((intptr_t)tag == ACTION) {
      action = value[0];
      napi_get_undefined(env, &result);
      return result;
    }
    if ((intptr_t)tag == AUDIO) {
      static Audio a;
      auto h = a.head.load();
      if (n == 2 && h - a.tail.load() < 7680 && lengths[0] == 1024 && lengths[1] == 1024) {
        for (int i = 0; i < 256; i++)
          for (int c = 0; c < 2; c++)
            a.samples[h++ % 8192] = ((float *)ptr[c])[i];
        a.head.store(h);
      }
      napi_create_uint32(env, (h - a.tail.load()) / 2, &result);
      return result;
    }
    if (!gpu)
      gpu = new Graphics();
    if ((intptr_t)tag == UPLOAD) {
      if (!ptr[3] || lengths[3] != size_t(value[1]) * value[2] * 4)
        throw std::runtime_error("Invalid RGBA map");
      gpu->upload(value[0] + 1, value[1], value[2], ptr[3]);
    } else if ((intptr_t)tag == GEOMETRY) {
      auto &b = value[0] == 1 ? gpu->vertices : gpu->indices;
      if (value[1] + lengths[2] > b.size)
        throw std::runtime_error("Geometry out of range");
      memcpy((char *)b.ptr + value[1], ptr[2], lengths[2]);
    } else {
      if (lengths[0] != 384 || lengths[2] % 32)
        throw std::runtime_error("Invalid draw data");
      gpu->draw((float *)ptr[0], ptr[1], lengths[1], (unsigned *)ptr[2], lengths[2] / 32, ptr[3], lengths[3]);
      ready = true;
    }
  } catch (const std::exception &e) {
    napi_throw_error(env, nullptr, e.what());
    return nullptr;
  }
  napi_get_undefined(env, &result);
  return result;
}
NAPI_MODULE_INIT() {
  const char *names[] = {"poll", "upload", "geometry", "draw", "audio", "action"};
  for (intptr_t i = 0; i < 6; i++) {
    napi_value fn;
    napi_create_function(env, names[i], NAPI_AUTO_LENGTH, i ? invoke : poll, (void *)i, &fn);
    napi_set_named_property(env, exports, names[i], fn);
  }
  return exports;
}
