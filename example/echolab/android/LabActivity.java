package dev.wfe;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import java.io.*;

public final class LabActivity extends Activity implements SurfaceHolder.Callback {
  static { System.loadLibrary("echo"); }
  private static native void surface(Surface s, int width, int height);
  private static native void run(String dir, String libs);
  private static native void event(int action, int id, float x, float y);
  private static native void active(boolean on);
  private static native int nextAction();
  private static boolean started;
  private TextView loading;
  private final Runnable actions = new Runnable() {
    public void run() {
      if (isDestroyed())
        return;
      int action = nextAction();
      if (action == 1 && loading.getVisibility() == View.VISIBLE)
        loading.setVisibility(View.GONE);
      if (action == 2)
        startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                                   .addCategory(Intent.CATEGORY_OPENABLE)
                                   .setType("application/json")
                                   .putExtra(Intent.EXTRA_TITLE, "EchoLab.json"),
                               2);
      if (action == 3)
        startActivityForResult(
            new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 3);
      if (action == 4) {
        loading.setText("加载失败，点按退出");
        loading.setVisibility(View.VISIBLE);
        loading.setOnClickListener(v -> {
          finish();
          android.os.Process.killProcess(android.os.Process.myPid());
        });
        return;
      }
      view.postDelayed(this, 100);
    }
  };
  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    super.onActivityResult(request, result, data);
    if (result != RESULT_OK || data == null || data.getData() == null)
      return;
    try (InputStream in = request == 2 ? new FileInputStream(new File(getFilesDir(), "export.json"))
                                       : getContentResolver().openInputStream(data.getData());
         OutputStream out = request == 2 ? getContentResolver().openOutputStream(data.getData(), "wt")
                                         : new FileOutputStream(new File(getFilesDir(), "import.json"))) {
      if (in == null || out == null)
        throw new IOException();
      byte[] block = new byte[8192];
      int total = 0, n;
      while ((n = in.read(block)) > 0) {
        total += n;
        if (total > 131072)
          throw new IOException();
        out.write(block, 0, n);
      }
      out.flush();
      if (request == 3)
        event(6, 0, 0, 0);
      else
        Toast.makeText(this, "进度已导出", Toast.LENGTH_SHORT).show();
    } catch (IOException | SecurityException e) {
      Toast.makeText(this, "读写进度失败", Toast.LENGTH_SHORT).show();
    }
  }
  private SurfaceView view;

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    Window w = getWindow();
    w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    WindowManager.LayoutParams p = w.getAttributes();
    p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
    Display d = getWindowManager().getDefaultDisplay();
    Display.Mode best = d.getMode();
    for (Display.Mode m : d.getSupportedModes())
      if (m.getPhysicalWidth() == best.getPhysicalWidth() &&
          m.getPhysicalHeight() == best.getPhysicalHeight() && m.getRefreshRate() > best.getRefreshRate())
        best = m;
    p.preferredDisplayModeId = best.getModeId();
    p.preferredRefreshRate = best.getRefreshRate();
    w.setAttributes(p);
    view = new SurfaceView(this);
    view.getHolder().addCallback(this);
    view.setOnTouchListener((v, e) -> {
      int a = e.getActionMasked();
      for (int i = 0; i < e.getPointerCount(); i++) {
        if (a != MotionEvent.ACTION_MOVE && a != MotionEvent.ACTION_CANCEL && i != e.getActionIndex())
          continue;
        event(a == 5 ? 0 : a == 6 ? 1 : a, e.getPointerId(i), e.getX(i), e.getY(i));
      }
      return true;
    });
    FrameLayout frame = new FrameLayout(this);
    frame.addView(view);
    loading = new TextView(this);
    loading.setGravity(Gravity.CENTER);
    loading.setText("回 声 实 验 室\n\nE C H O   L A B    /    0 7\n\n正在加载场景…");
    loading.setTextColor(0xfff6cf8b);
    loading.setBackgroundColor(0xff070e13);
    loading.setTextSize(18);
    loading.setClickable(true);
    frame.addView(loading);
    setContentView(frame);
    view.post(actions);
  }
  @Override
  public void onWindowFocusChanged(boolean focused) {
    super.onWindowFocusChanged(focused);
    if (focused)
      view.setSystemUiVisibility(5894);
  }
  public void surfaceCreated(SurfaceHolder holder) {}
  public void surfaceDestroyed(SurfaceHolder holder) { surface(null, 0, 0); }
  public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
    if (android.os.Build.VERSION.SDK_INT >= 30)
      holder.getSurface().setFrameRate(getWindow().getAttributes().preferredRefreshRate,
                                       Surface.FRAME_RATE_COMPATIBILITY_DEFAULT);
    surface(holder.getSurface(), width, height);
    if (started)
      return;
    started = true;
    new Thread(null, () -> {
      try {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_DISPLAY);
        File dir = getFilesDir();
        byte[] block = new byte[65536];
        for (String f : getAssets().list("app")) {
          try (InputStream in = getAssets().open("app/" + f);
               OutputStream out = new FileOutputStream(new File(dir, f))) {
            int n;
            while ((n = in.read(block)) > 0)
              out.write(block, 0, n);
          }
        }
        run(dir.getPath(), getApplicationInfo().nativeLibraryDir);
      } catch (Exception e) {
        android.util.Log.e("EchoLab", "Startup", e);
        runOnUiThread(() -> loading.setText("加载资源失败"));
      }
    }, "EchoLab", 16 * 1024 * 1024).start();
  }
  @Override
  public void onPause() {
    active(false);
    super.onPause();
  }
  @Override
  public void onResume() {
    super.onResume();
    active(true);
  }
  @Override
  public void onBackPressed() {
    event(4, 0, 0, 0);
  }
}
