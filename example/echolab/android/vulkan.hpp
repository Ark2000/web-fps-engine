#pragma once
#define VK_USE_PLATFORM_ANDROID_KHR
#include <algorithm>
#include <array>
#include <fstream>
#include <memory>
#include <unordered_map>
#include <vulkan/vulkan.h>
#define VK(call)                                                                                             \
  do {                                                                                                       \
    VkResult r_ = (call);                                                                                    \
    if (r_ != VK_SUCCESS)                                                                                    \
      throw std::runtime_error(std::string(#call) + " " + std::to_string(r_));                               \
  } while (0)
struct Buffer {
  VkBuffer b{};
  VkDeviceMemory mem{};
  void *ptr{};
  size_t size{};
};
struct Image {
  VkImage img{};
  VkDeviceMemory mem{};
  VkImageView view{};
  VkDescriptorSet set{};
  unsigned w{}, h{}, levels{1};
};
struct Target {
  Image color, z;
  VkFramebuffer fb{};
};
struct Slot {
  VkCommandBuffer cmd{};
  VkSemaphore acquire{};
  VkFence fence{};
  Buffer data, staging;
  VkDescriptorSet set{};
};
struct Graphics {
  VkInstance instance{};
  VkPhysicalDevice gpu{};
  VkDevice dev{};
  VkQueue queue{};
  unsigned family = 0;
  VkPhysicalDeviceMemoryProperties memory{};
  VkCommandPool pool{};
  VkDescriptorPool descriptors{};
  VkDescriptorSetLayout table{}, sample{};
  VkPipelineLayout layout{};
  VkRenderPass world{}, display{}, direct{};
  VkPipeline pipes[8]{}, fastPipes[8]{}, quad{}, overlay{};
  VkSampler linear{}, nearest{}, repeat{};
  VkSurfaceKHR surface{};
  VkSwapchainKHR swap{};
  VkFormat format{};
  VkExtent2D extent{};
  std::vector<Target> screens, fastScreens;
  std::vector<VkSemaphore> presents;
  unsigned version = 0, frame = 0;
  Slot slots[3]{};
  Buffer vertices, indices;
  Target scene, mirror, shadow;
  Image hud;
  // Skip transparent HUD tiles, retaining a two-texel border for bilinear filtering.
  static constexpr int cols = 20, bands = 9;
  unsigned occupied[bands]{};
  void scanHud(const uint32_t *pixels, int w, int h) {
    for (int y = 0; y < bands; y++) {
      occupied[y] = 0;
      for (int x = 0; x < cols; x++) {
        unsigned alpha = 0;
        const int left = std::max(0, x * w / cols - 2), right = std::min(w, (x + 1) * w / cols + 2);
        for (int j = std::max(0, y * h / bands - 2); j < std::min(h, (y + 1) * h / bands + 2); j++) {
          for (int i = left; i < right; i++)
            alpha |= pixels[j * w + i];
          if (alpha)
            break;
        }
        if (alpha)
          occupied[y] |= 1u << x;
      }
    }
  }
  void drawHud(VkCommandBuffer cmd, const float *f) {
    for (int y = 0; y < bands; y++) {
      unsigned mask = occupied[y];
      float radius = f[82] * 1.5f;
      if (radius > 0 && std::abs(f[81] - (y + .5f) * hud.h / bands) < radius + .5f * hud.h / bands) {
        for (int x = 0; x < cols; x++)
          if (std::abs(f[80] - (x + .5f) * hud.w / cols) < radius + .5f * hud.w / cols)
            mask |= 1u << x;
      }
      for (int x = 0; x < cols;) {
        if (!(mask & (1u << x))) {
          x++;
          continue;
        }
        const int first = x;
        while (x < cols && (mask & (1u << x)))
          x++;
        int l = first * extent.width / cols, t = y * extent.height / bands;
        VkRect2D r{{l, t}, {x * extent.width / cols - l, (y + 1) * extent.height / bands - t}};
        vkCmdSetScissor(cmd, 0, 1, &r);
        vkCmdDraw(cmd, 3, 1, 0, 0);
      }
    }
  }
  std::unordered_map<unsigned, Image> maps;
  Graphics() {
    VkApplicationInfo app{VK_STRUCTURE_TYPE_APPLICATION_INFO};
    app.apiVersion = VK_API_VERSION_1_1;
    app.pApplicationName = "EchoLab";
    const char *ext[] = {"VK_KHR_surface", "VK_KHR_android_surface"};
    VkInstanceCreateInfo inst{VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO};
    inst.pApplicationInfo = &app;
    inst.enabledExtensionCount = 2;
    inst.ppEnabledExtensionNames = ext;
    VK(vkCreateInstance(&inst, nullptr, &instance));
    unsigned n = 1;
    VK(vkEnumeratePhysicalDevices(instance, &n, &gpu));
    VkPhysicalDeviceProperties properties;
    vkGetPhysicalDeviceProperties(gpu, &properties);
    LOG("Vulkan %s", properties.deviceName);
    vkGetPhysicalDeviceMemoryProperties(gpu, &memory);
    vkGetPhysicalDeviceQueueFamilyProperties(gpu, &n, nullptr);
    std::vector<VkQueueFamilyProperties> props(n);
    vkGetPhysicalDeviceQueueFamilyProperties(gpu, &n, props.data());
    while (family < n && !(props[family].queueFlags & VK_QUEUE_GRAPHICS_BIT))
      family++;
    float priority = 1;
    VkDeviceQueueCreateInfo q{VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO};
    q.queueFamilyIndex = family;
    q.queueCount = 1;
    q.pQueuePriorities = &priority;
    const char *swapExt = "VK_KHR_swapchain";
    VkDeviceCreateInfo device{VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO};
    device.queueCreateInfoCount = 1;
    device.pQueueCreateInfos = &q;
    device.enabledExtensionCount = 1;
    device.ppEnabledExtensionNames = &swapExt;
    VK(vkCreateDevice(gpu, &device, nullptr, &dev));
    vkGetDeviceQueue(dev, family, 0, &queue);
    VkCommandPoolCreateInfo cp{VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO};
    cp.queueFamilyIndex = family;
    cp.flags = VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT;
    VK(vkCreateCommandPool(dev, &cp, nullptr, &pool));
    VkDescriptorPoolSize sizes[] = {{VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 3},
                                    {VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 2048}};
    VkDescriptorPoolCreateInfo dp{VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO};
    dp.flags = VK_DESCRIPTOR_POOL_CREATE_FREE_DESCRIPTOR_SET_BIT;
    dp.maxSets = 2051;
    dp.poolSizeCount = 2;
    dp.pPoolSizes = sizes;
    VK(vkCreateDescriptorPool(dev, &dp, nullptr, &descriptors));
    for (unsigned i = 0; i < 2; i++) {
      VkDescriptorSetLayoutBinding binding{
          0, sizes[i].type, 1, VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, nullptr};
      VkDescriptorSetLayoutCreateInfo dl{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO};
      dl.bindingCount = 1;
      dl.pBindings = &binding;
      VK(vkCreateDescriptorSetLayout(dev, &dl, nullptr, i ? &sample : &table));
    }
    VkDescriptorSetLayout sets[] = {table, sample, sample, sample};
    VkPushConstantRange range{VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, 4};
    VkPipelineLayoutCreateInfo pl{VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO};
    pl.setLayoutCount = 4;
    pl.pSetLayouts = sets;
    pl.pushConstantRangeCount = 1;
    pl.pPushConstantRanges = &range;
    VK(vkCreatePipelineLayout(dev, &pl, nullptr, &layout));
    VkSamplerCreateInfo si{VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO};
    si.addressModeU = si.addressModeV = si.addressModeW = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
    VK(vkCreateSampler(dev, &si, nullptr, &nearest));
    si.magFilter = si.minFilter = VK_FILTER_LINEAR;
    VK(vkCreateSampler(dev, &si, nullptr, &linear));
    si.mipmapMode = VK_SAMPLER_MIPMAP_MODE_LINEAR;
    si.maxLod = 15;
    si.addressModeU = si.addressModeV = VK_SAMPLER_ADDRESS_MODE_REPEAT;
    VK(vkCreateSampler(dev, &si, nullptr, &repeat));
    for (auto &s : slots) {
      s.cmd = command();
      s.acquire = semaphore();
      VkFenceCreateInfo fc{VK_STRUCTURE_TYPE_FENCE_CREATE_INFO};
      fc.flags = VK_FENCE_CREATE_SIGNALED_BIT;
      VK(vkCreateFence(dev, &fc, nullptr, &s.fence));
      s.data = buffer(1024 * 1024, VK_BUFFER_USAGE_STORAGE_BUFFER_BIT);
      s.set = descriptor(table);
      VkDescriptorBufferInfo info{s.data.b, 0, s.data.size};
      VkWriteDescriptorSet write{VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET};
      write.dstSet = s.set;
      write.descriptorCount = 1;
      write.descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
      write.pBufferInfo = &info;
      vkUpdateDescriptorSets(dev, 1, &write, 0, nullptr);
    }
    vertices = buffer(32 * 800000, VK_BUFFER_USAGE_VERTEX_BUFFER_BIT);
    indices = buffer(4 * 1800000, VK_BUFFER_USAGE_INDEX_BUFFER_BIT);
    world = renderPass(VK_FORMAT_R8G8B8A8_UNORM, false);
    pipelines(false);
    uint32_t white = ~0u;
    upload(0, 1, 1, &white);
  }
  VkDeviceMemory allocate(VkMemoryRequirements r, unsigned flags) {
    VkMemoryAllocateInfo a{VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO};
    a.allocationSize = r.size;
    for (unsigned i = 0; i < memory.memoryTypeCount; i++)
      if ((r.memoryTypeBits & (1u << i)) && (memory.memoryTypes[i].propertyFlags & flags) == flags) {
        a.memoryTypeIndex = i;
        VkDeviceMemory m;
        VK(vkAllocateMemory(dev, &a, nullptr, &m));
        return m;
      }
    throw std::runtime_error("No compatible GPU memory");
  }
  Buffer buffer(size_t size, unsigned usage) {
    Buffer b{};
    b.size = size;
    VkBufferCreateInfo bi{VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO};
    bi.size = size;
    bi.usage = usage;
    VK(vkCreateBuffer(dev, &bi, nullptr, &b.b));
    VkMemoryRequirements r;
    vkGetBufferMemoryRequirements(dev, b.b, &r);
    b.mem = allocate(r, VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT);
    VK(vkBindBufferMemory(dev, b.b, b.mem, 0));
    VK(vkMapMemory(dev, b.mem, 0, size, 0, &b.ptr));
    return b;
  }
  void release(Buffer &b) {
    if (b.mem) {
      vkUnmapMemory(dev, b.mem);
      vkDestroyBuffer(dev, b.b, nullptr);
      vkFreeMemory(dev, b.mem, nullptr);
      b = {};
    }
  }
  VkDescriptorSet descriptor(VkDescriptorSetLayout type) {
    VkDescriptorSetAllocateInfo a{VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO};
    a.descriptorPool = descriptors;
    a.descriptorSetCount = 1;
    a.pSetLayouts = &type;
    VkDescriptorSet set;
    VK(vkAllocateDescriptorSets(dev, &a, &set));
    return set;
  }
  VkSemaphore semaphore() {
    VkSemaphoreCreateInfo si{VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO};
    VkSemaphore s;
    VK(vkCreateSemaphore(dev, &si, nullptr, &s));
    return s;
  }
  VkCommandBuffer command() {
    VkCommandBufferAllocateInfo ca{VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO};
    ca.commandPool = pool;
    ca.commandBufferCount = 1;
    VkCommandBuffer c;
    VK(vkAllocateCommandBuffers(dev, &ca, &c));
    return c;
  }
  Image image(unsigned w, unsigned h, VkFormat fmt, VkImageUsageFlags usage, VkSampler sampler,
              VkImage existing = {}) {
    Image t{};
    t.w = w;
    t.h = h;
    t.img = existing;
    if (!existing) {
      VkImageCreateInfo i{VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO};
      i.imageType = VK_IMAGE_TYPE_2D;
      i.format = fmt;
      i.extent = {w, h, 1};
      if (sampler == repeat)
        t.levels = 32 - __builtin_clz(std::max(w, h));
      i.mipLevels = t.levels;
      i.arrayLayers = 1;
      i.samples = VK_SAMPLE_COUNT_1_BIT;
      i.usage = usage | VK_IMAGE_USAGE_SAMPLED_BIT;
      VK(vkCreateImage(dev, &i, nullptr, &t.img));
      VkMemoryRequirements r;
      vkGetImageMemoryRequirements(dev, t.img, &r);
      t.mem = allocate(r, VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
      VK(vkBindImageMemory(dev, t.img, t.mem, 0));
    }
    VkImageViewCreateInfo vi{VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO};
    vi.image = t.img;
    vi.format = fmt;
    vi.viewType = VK_IMAGE_VIEW_TYPE_2D;
    vi.subresourceRange = {fmt == VK_FORMAT_D32_SFLOAT ? VK_IMAGE_ASPECT_DEPTH_BIT
                                                       : VK_IMAGE_ASPECT_COLOR_BIT,
                           0, t.levels, 0, 1};
    VK(vkCreateImageView(dev, &vi, nullptr, &t.view));
    if (sampler) {
      t.set = descriptor(sample);
      VkDescriptorImageInfo info{sampler, t.view, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
      VkWriteDescriptorSet wr{VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET};
      wr.dstSet = t.set;
      wr.descriptorType = VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER;
      wr.descriptorCount = 1;
      wr.pImageInfo = &info;
      vkUpdateDescriptorSets(dev, 1, &wr, 0, nullptr);
    }
    return t;
  }
  void release(Image &i) {
    if (i.set)
      vkFreeDescriptorSets(dev, descriptors, 1, &i.set);
    if (i.view)
      vkDestroyImageView(dev, i.view, nullptr);
    if (i.mem) {
      vkDestroyImage(dev, i.img, nullptr);
      vkFreeMemory(dev, i.mem, nullptr);
    }
    i = {};
  }
  void copy(VkCommandBuffer cmd, Buffer &b, Image &i) {
    VkImageMemoryBarrier bar{VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER};
    bar.image = i.img;
    bar.subresourceRange = {VK_IMAGE_ASPECT_COLOR_BIT, 0, i.levels, 0, 1};
    bar.srcQueueFamilyIndex = bar.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    bar.newLayout = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL;
    bar.dstAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT;
    vkCmdPipelineBarrier(cmd, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, 0, 0,
                         nullptr, 0, nullptr, 1, &bar);
    VkBufferImageCopy region{};
    region.imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
    region.imageExtent = {i.w, i.h, 1};
    vkCmdCopyBufferToImage(cmd, b.b, i.img, bar.newLayout, 1, &region);
    for (unsigned level = 1; level < i.levels; level++) {
      bar.subresourceRange.baseMipLevel = level - 1;
      bar.subresourceRange.levelCount = 1;
      bar.oldLayout = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL;
      bar.newLayout = VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL;
      bar.srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT;
      bar.dstAccessMask = VK_ACCESS_TRANSFER_READ_BIT;
      vkCmdPipelineBarrier(cmd, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_TRANSFER_BIT, 0, 0, nullptr,
                           0, nullptr, 1, &bar);
      VkImageBlit blit{};
      blit.srcSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, level - 1, 0, 1};
      blit.dstSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, level, 0, 1};
      blit.srcOffsets[1] = {std::max(1, int(i.w >> (level - 1))), std::max(1, int(i.h >> (level - 1))), 1};
      blit.dstOffsets[1] = {std::max(1, int(i.w >> level)), std::max(1, int(i.h >> level)), 1};
      vkCmdBlitImage(cmd, i.img, bar.newLayout, i.img, bar.oldLayout, 1, &blit, VK_FILTER_LINEAR);
      bar.oldLayout = bar.newLayout;
      bar.newLayout = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
      bar.srcAccessMask = VK_ACCESS_TRANSFER_READ_BIT;
      bar.dstAccessMask = VK_ACCESS_SHADER_READ_BIT;
      vkCmdPipelineBarrier(cmd, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, 0, 0,
                           nullptr, 0, nullptr, 1, &bar);
    }
    bar.subresourceRange.baseMipLevel = i.levels - 1;
    bar.oldLayout = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL;
    bar.newLayout = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
    bar.srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT;
    bar.dstAccessMask = VK_ACCESS_SHADER_READ_BIT;
    vkCmdPipelineBarrier(cmd, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT, 0, 0,
                         nullptr, 0, nullptr, 1, &bar);
  }
  void upload(unsigned id, unsigned w, unsigned h, const void *data) {
    auto &t = maps[id];
    if (t.img) {
      vkDeviceWaitIdle(dev);
      release(t);
    }
    t = image(w, h, VK_FORMAT_R8G8B8A8_SRGB,
              VK_IMAGE_USAGE_TRANSFER_DST_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT, repeat);
    auto b = buffer(w * h * 4, VK_BUFFER_USAGE_TRANSFER_SRC_BIT);
    memcpy(b.ptr, data, b.size);
    auto c = command();
    VkCommandBufferBeginInfo begin{VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO};
    VK(vkBeginCommandBuffer(c, &begin));
    copy(c, b, t);
    VK(vkEndCommandBuffer(c));
    VkSubmitInfo si{VK_STRUCTURE_TYPE_SUBMIT_INFO};
    si.commandBufferCount = 1;
    si.pCommandBuffers = &c;
    VK(vkQueueSubmit(queue, 1, &si, {}));
    VK(vkQueueWaitIdle(queue));
    vkFreeCommandBuffers(dev, pool, 1, &c);
    release(b);
  }
  VkRenderPass renderPass(VkFormat fmt, bool present, bool fast = false) {
    VkAttachmentDescription a[2]{};
    for (int i = 0; i < 2; i++) {
      a[i].format = i ? VK_FORMAT_D32_SFLOAT : fmt;
      a[i].samples = VK_SAMPLE_COUNT_1_BIT;
      a[i].loadOp = VK_ATTACHMENT_LOAD_OP_CLEAR;
      a[i].storeOp = VK_ATTACHMENT_STORE_OP_STORE;
      a[i].stencilLoadOp = VK_ATTACHMENT_LOAD_OP_DONT_CARE;
      a[i].stencilStoreOp = VK_ATTACHMENT_STORE_OP_DONT_CARE;
      if (fast && i)
        a[i].storeOp = VK_ATTACHMENT_STORE_OP_DONT_CARE;
      a[i].finalLayout = fast && i ? VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL
                         : present ? VK_IMAGE_LAYOUT_PRESENT_SRC_KHR
                                   : VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
    }
    VkAttachmentReference col{0, VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL},
        z{1, VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL};
    VkSubpassDescription sub{};
    sub.colorAttachmentCount = 1;
    sub.pColorAttachments = &col;
    sub.pDepthStencilAttachment = present && !fast ? nullptr : &z;
    VkSubpassDependency dep[2]{};
    unsigned stages = VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT |
                      VK_PIPELINE_STAGE_EARLY_FRAGMENT_TESTS_BIT | VK_PIPELINE_STAGE_LATE_FRAGMENT_TESTS_BIT;
    unsigned writes = VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT | VK_ACCESS_DEPTH_STENCIL_ATTACHMENT_WRITE_BIT;
    dep[0] = {VK_SUBPASS_EXTERNAL,
              0,
              VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT | stages,
              stages,
              VK_ACCESS_SHADER_READ_BIT | writes,
              writes,
              0};
    dep[1] = {0,      VK_SUBPASS_EXTERNAL,       stages, VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT,
              writes, VK_ACCESS_SHADER_READ_BIT, 0};
    VkRenderPassCreateInfo pass{VK_STRUCTURE_TYPE_RENDER_PASS_CREATE_INFO};
    pass.attachmentCount = present && !fast ? 1 : 2;
    pass.pAttachments = a;
    pass.subpassCount = 1;
    pass.pSubpasses = &sub;
    pass.dependencyCount = present ? 0 : 2;
    pass.pDependencies = dep;
    VkRenderPass result;
    VK(vkCreateRenderPass(dev, &pass, nullptr, &result));
    return result;
  }
  VkShaderModule shader(std::string name) {
    std::ifstream in(name + ".spv", std::ios::binary | std::ios::ate);
    if (!in)
      throw std::runtime_error("Missing shader " + name);
    size_t size = in.tellg();
    std::vector<uint32_t> code(size / 4);
    in.seekg(0);
    in.read((char *)code.data(), size);
    VkShaderModuleCreateInfo ci{VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO};
    ci.codeSize = size;
    ci.pCode = code.data();
    VkShaderModule m;
    VK(vkCreateShaderModule(dev, &ci, nullptr, &m));
    return m;
  }
  void pipelines(bool screen, bool fast = false) {
    VkPipelineShaderStageCreateInfo stages[2]{};
    for (int i = 0; i < 2; i++) {
      auto &s = stages[i];
      s.sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
      s.module = shader((fast && i ? "fast-" : "") + std::string(screen ? "quad" : "world") +
                        (i ? ".frag" : ".vert"));
      s.stage = i ? VK_SHADER_STAGE_FRAGMENT_BIT : VK_SHADER_STAGE_VERTEX_BIT;
      s.pName = "main";
    }
    VkVertexInputBindingDescription binding{0, 32, VK_VERTEX_INPUT_RATE_VERTEX};
    VkVertexInputAttributeDescription attrib[] = {{0, 0, VK_FORMAT_R32G32B32_SFLOAT, 0},
                                                  {1, 0, VK_FORMAT_R32G32B32_SFLOAT, 12},
                                                  {2, 0, VK_FORMAT_R32G32_SFLOAT, 24}};
    VkPipelineVertexInputStateCreateInfo vertex{VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO};
    if (!screen) {
      vertex.vertexBindingDescriptionCount = 1;
      vertex.pVertexBindingDescriptions = &binding;
      vertex.vertexAttributeDescriptionCount = 3;
      vertex.pVertexAttributeDescriptions = attrib;
    }
    VkPipelineInputAssemblyStateCreateInfo assembly{
        VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO};
    assembly.topology = VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST;
    VkPipelineViewportStateCreateInfo viewport{VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO};
    viewport.viewportCount = viewport.scissorCount = 1;
    VkPipelineRasterizationStateCreateInfo raster{VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO};
    raster.lineWidth = 1;
    raster.frontFace = VK_FRONT_FACE_COUNTER_CLOCKWISE;
    VkPipelineMultisampleStateCreateInfo ms{VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO};
    ms.rasterizationSamples = VK_SAMPLE_COUNT_1_BIT;
    VkPipelineDepthStencilStateCreateInfo depth{VK_STRUCTURE_TYPE_PIPELINE_DEPTH_STENCIL_STATE_CREATE_INFO};
    depth.depthTestEnable = !screen;
    depth.depthCompareOp = VK_COMPARE_OP_LESS_OR_EQUAL;
    VkPipelineColorBlendAttachmentState a{};
    a.colorWriteMask = 15;
    a.srcColorBlendFactor = VK_BLEND_FACTOR_SRC_ALPHA;
    a.srcAlphaBlendFactor = VK_BLEND_FACTOR_ONE;
    a.dstAlphaBlendFactor = VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA;
    VkPipelineColorBlendStateCreateInfo blend{VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO};
    blend.attachmentCount = 1;
    blend.pAttachments = &a;
    VkDynamicState dyn[] = {VK_DYNAMIC_STATE_VIEWPORT, VK_DYNAMIC_STATE_SCISSOR};
    VkPipelineDynamicStateCreateInfo dynamic{VK_STRUCTURE_TYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO};
    dynamic.dynamicStateCount = 2;
    dynamic.pDynamicStates = dyn;
    VkGraphicsPipelineCreateInfo ci{VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO};
    ci.stageCount = 2;
    ci.pStages = stages;
    ci.pVertexInputState = &vertex;
    ci.pInputAssemblyState = &assembly;
    ci.pViewportState = &viewport;
    ci.pRasterizationState = &raster;
    ci.pMultisampleState = &ms;
    ci.pDepthStencilState = &depth;
    ci.pColorBlendState = &blend;
    ci.pDynamicState = &dynamic;
    ci.layout = layout;
    ci.renderPass = fast ? direct : screen ? display : world;
    auto normal = stages[1].module;
    auto opaque = fast && !screen ? shader("opaque.frag") : normal;
    for (int i = 0; i < (screen ? 1 : 8); i++) {
      stages[1].module = i % 4 == 0 ? opaque : normal;
      raster.cullMode = screen || i >= 4 ? VK_CULL_MODE_NONE : VK_CULL_MODE_BACK_BIT;
      depth.depthWriteEnable = !screen && i % 4 < 2;
      a.blendEnable = i % 4 >= 2 || (screen && fast);
      a.srcColorBlendFactor = screen ? VK_BLEND_FACTOR_ONE : VK_BLEND_FACTOR_SRC_ALPHA;
      a.dstColorBlendFactor = i % 4 == 3 ? VK_BLEND_FACTOR_ONE : VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA;
      VK(vkCreateGraphicsPipelines(dev, {}, 1, &ci, nullptr,
                                   screen ? (fast ? &overlay : &quad) : (fast ? &fastPipes[i] : &pipes[i])));
    }
    if (opaque != normal)
      vkDestroyShaderModule(dev, opaque, nullptr);
    for (auto &s : stages)
      vkDestroyShaderModule(dev, s.module, nullptr);
  }
  Target target(unsigned w, unsigned h, VkImage swapImage = {}, bool fast = false) {
    Target t{};
    t.color = image(w, h, swapImage ? format : VK_FORMAT_R8G8B8A8_UNORM, VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT,
                    swapImage ? nullptr : linear, swapImage);
    if (!swapImage || fast)
      t.z = image(w, h, VK_FORMAT_D32_SFLOAT, VK_IMAGE_USAGE_DEPTH_STENCIL_ATTACHMENT_BIT, nearest);
    VkImageView views[] = {t.color.view, t.z.view};
    VkFramebufferCreateInfo fb{VK_STRUCTURE_TYPE_FRAMEBUFFER_CREATE_INFO};
    fb.renderPass = fast ? direct : swapImage ? display : world;
    fb.attachmentCount = swapImage && !fast ? 1 : 2;
    fb.pAttachments = views;
    fb.width = w;
    fb.height = h;
    fb.layers = 1;
    VK(vkCreateFramebuffer(dev, &fb, nullptr, &t.fb));
    return t;
  }
  void release(Target &t) {
    if (t.fb)
      vkDestroyFramebuffer(dev, t.fb, nullptr);
    release(t.color);
    release(t.z);
    t = {};
  }
  void resize(Target &t, unsigned w, unsigned h) {
    if (t.color.w == w && t.color.h == h)
      return;
    VK(vkDeviceWaitIdle(dev));
    release(t);
    t = target(w, h);
  }
  void reset() {
    vkDeviceWaitIdle(dev);
    for (auto &s : screens)
      release(s);
    screens.clear();
    for (auto &s : fastScreens)
      release(s);
    fastScreens.clear();
    for (auto s : presents)
      vkDestroySemaphore(dev, s, nullptr);
    presents.clear();
    if (swap)
      vkDestroySwapchainKHR(dev, swap, nullptr);
    if (surface)
      vkDestroySurfaceKHR(instance, surface, nullptr);
    swap = {};
    surface = {};
    version = 0;
  }
  void connect(ANativeWindow *win, unsigned gen) {
    reset();
    VkAndroidSurfaceCreateInfoKHR a{VK_STRUCTURE_TYPE_ANDROID_SURFACE_CREATE_INFO_KHR};
    a.window = win;
    VK(vkCreateAndroidSurfaceKHR(instance, &a, nullptr, &surface));
    VkSurfaceCapabilitiesKHR caps;
    VK(vkGetPhysicalDeviceSurfaceCapabilitiesKHR(gpu, surface, &caps));
    unsigned n = 0;
    VK(vkGetPhysicalDeviceSurfaceFormatsKHR(gpu, surface, &n, nullptr));
    std::vector<VkSurfaceFormatKHR> formats(n);
    VK(vkGetPhysicalDeviceSurfaceFormatsKHR(gpu, surface, &n, formats.data()));
    auto selected = formats.at(0);
    for (auto f : formats)
      if (f.format == VK_FORMAT_R8G8B8A8_UNORM)
        selected = f;
    if (!display || format != selected.format) {
      if (quad)
        vkDestroyPipeline(dev, quad, nullptr);
      if (display)
        vkDestroyRenderPass(dev, display, nullptr);
      if (direct) {
        for (auto p : fastPipes)
          vkDestroyPipeline(dev, p, nullptr);
        vkDestroyPipeline(dev, overlay, nullptr);
        vkDestroyRenderPass(dev, direct, nullptr);
      }
      format = selected.format;
      direct = renderPass(format, true, true);
      pipelines(false, true);
      pipelines(true, true);
      display = renderPass(format, true);
      pipelines(true);
    }
    extent = caps.currentExtent;
    VkSwapchainCreateInfoKHR ci{VK_STRUCTURE_TYPE_SWAPCHAIN_CREATE_INFO_KHR};
    ci.surface = surface;
    ci.minImageCount = std::max(3u, caps.minImageCount);
    if (caps.maxImageCount)
      ci.minImageCount = std::min(ci.minImageCount, caps.maxImageCount);
    ci.imageFormat = format;
    ci.imageColorSpace = selected.colorSpace;
    ci.imageExtent = extent;
    ci.imageArrayLayers = 1;
    ci.imageUsage = VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT;
    ci.preTransform = (caps.supportedTransforms & VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR)
                          ? VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR
                          : caps.currentTransform;
    ci.compositeAlpha = VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR;
    ci.presentMode = VK_PRESENT_MODE_FIFO_KHR;
    ci.clipped = true;
    VK(vkCreateSwapchainKHR(dev, &ci, nullptr, &swap));
    VK(vkGetSwapchainImagesKHR(dev, swap, &n, nullptr));
    std::vector<VkImage> images(n);
    VK(vkGetSwapchainImagesKHR(dev, swap, &n, images.data()));
    for (auto i : images) {
      screens.push_back(target(extent.width, extent.height, i));
      fastScreens.push_back(target(extent.width, extent.height, i, true));
      presents.push_back(semaphore());
    }
    LOG("Swapchain %u x %u, %u images transform %u", extent.width, extent.height, n, ci.preTransform);
    version = gen;
  }
  void draw(float *f, void *rows, size_t bytes, unsigned *calls, unsigned count, void *pixels,
            size_t length) {
    ANativeWindow *win;
    unsigned gen;
    {
      std::lock_guard<std::mutex> lock(gate);
      if (!window || !running)
        return;
      win = window;
      gen = generation;
      ANativeWindow_acquire(win);
    }
    std::unique_ptr<ANativeWindow, decltype(&ANativeWindow_release)> hold(win, ANativeWindow_release);
    if (version != gen)
      connect(win, gen);
    unsigned w = f[44], h = f[45], uw = f[62], uh = f[63];
    if (!w || !h || w > 8192 || h > 8192 || bytes + 384 > slots[0].data.size)
      throw std::runtime_error("Bad frame data");
    bool fast = f[61] && w == extent.width && h == extent.height && f[19] == 0;
    if (!fast)
      resize(scene, w, h);
    if (f[49])
      resize(mirror, std::max(1u, unsigned(w * f[58])), std::max(1u, unsigned(h * f[58])));
    if (f[50])
      resize(shadow, 768, 768);
    auto &s = slots[frame++ % 3];
    VK(vkWaitForFences(dev, 1, &s.fence, true, UINT64_MAX));
    unsigned index;
    auto status = vkAcquireNextImageKHR(dev, swap, UINT64_MAX, s.acquire, {}, &index);
    if (status == VK_ERROR_OUT_OF_DATE_KHR || status == VK_ERROR_SURFACE_LOST_KHR) {
      reset();
      return;
    }
    if (status != VK_SUBOPTIMAL_KHR)
      VK(status);
    memcpy(s.data.ptr, f, 384);
    memcpy((char *)s.data.ptr + 384, rows, bytes);
    auto cmd = s.cmd;
    VK(vkResetCommandBuffer(cmd, 0));
    VkCommandBufferBeginInfo begin{VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO};
    begin.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
    VK(vkBeginCommandBuffer(cmd, &begin));
    if (length) {
      if (length != size_t(uw) * uh * 4)
        throw std::runtime_error("Bad HUD size");
      scanHud((const uint32_t *)pixels, uw, uh);
      if (hud.w != uw || hud.h != uh) {
        VK(vkDeviceWaitIdle(dev));
        release(hud);
        hud = image(uw, uh, VK_FORMAT_R8G8B8A8_UNORM, VK_IMAGE_USAGE_TRANSFER_DST_BIT, linear);
      }
      if (s.staging.size < length) {
        release(s.staging);
        s.staging = buffer(length, VK_BUFFER_USAGE_TRANSFER_SRC_BIT);
      }
      memcpy(s.staging.ptr, pixels, length);
      copy(cmd, s.staging, hud);
    }
    auto start = [&](Target &t, int mode, VkDescriptorSet tex, VkDescriptorSet aux, VkDescriptorSet z) {
      VkClearValue clear[2]{};
      clear[0].color = {{.053f, .082f, .09f, 1}};
      clear[1].depthStencil = {1, 0};
      VkRenderPassBeginInfo rp{VK_STRUCTURE_TYPE_RENDER_PASS_BEGIN_INFO};
      rp.renderPass = fast ? direct : mode == 3 ? display : world;
      rp.framebuffer = t.fb;
      rp.renderArea.extent = {t.color.w, t.color.h};
      rp.clearValueCount = mode == 3 ? 1 : 2;
      rp.pClearValues = clear;
      vkCmdBeginRenderPass(cmd, &rp, VK_SUBPASS_CONTENTS_INLINE);
      VkViewport v{0, 0, float(t.color.w), float(t.color.h), 0, 1};
      vkCmdSetViewport(cmd, 0, 1, &v);
      vkCmdSetScissor(cmd, 0, 1, &rp.renderArea);
      VkDescriptorSet sets[] = {s.set, tex, aux, z};
      vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_GRAPHICS, layout, 0, 4, sets, 0, nullptr);
      vkCmdPushConstants(cmd, layout, VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT, 0, 4, &mode);
    };
    VkDeviceSize offset = 0;
    vkCmdBindVertexBuffers(cmd, 0, 1, &vertices.b, &offset);
    vkCmdBindIndexBuffer(cmd, indices.b, 0, VK_INDEX_TYPE_UINT32);
    auto white = maps.at(0).set;
    for (int mode = 2; mode >= 0; mode--) {
      if ((mode == 2 && !f[50]) || (mode == 1 && !f[49]))
        continue;
      start(mode == 2   ? shadow
            : mode == 1 ? mirror
            : fast      ? fastScreens[index]
                        : scene,
            mode, white, !mode && f[49] ? mirror.color.set : white, !mode && f[50] ? shadow.z.set : white);
      unsigned mask = mode == 2 ? 2 : mode == 1 ? 4 : 1, prev = ~0u, texture = ~0u;
      for (unsigned j = 0; j < count; j++) {
        auto i = calls + j * 8;
        if (!(i[7] & mask))
          continue;
        unsigned pipeline = i[6] | (mode == 1 ? 4 : 0);
        if (pipeline != prev) {
          vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_GRAPHICS,
                            fast ? fastPipes[pipeline] : pipes[pipeline]);
          prev = pipeline;
        }
        if (texture != i[5] && mode != 2) {
          texture = i[5];
          auto set = maps.at(texture + 1).set;
          vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_GRAPHICS, layout, 1, 1, &set, 0, nullptr);
        }
        vkCmdDrawIndexed(cmd, i[0], i[1], i[2], i[3], i[4]);
      }
      if (!fast)
        vkCmdEndRenderPass(cmd);
    }
    if (fast)
      vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_GRAPHICS, layout, 1, 1, &hud.set, 0, nullptr);
    else
      start(screens[index], 3, hud.set, scene.color.set, scene.z.set);
    vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_GRAPHICS, fast ? overlay : quad);
    if (fast)
      drawHud(cmd, f);
    else
      vkCmdDraw(cmd, 3, 1, 0, 0);
    vkCmdEndRenderPass(cmd);
    VK(vkEndCommandBuffer(cmd));
    VK(vkResetFences(dev, 1, &s.fence));
    VkPipelineStageFlags wait = VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT;
    VkSubmitInfo si{VK_STRUCTURE_TYPE_SUBMIT_INFO};
    si.waitSemaphoreCount = 1;
    si.pWaitSemaphores = &s.acquire;
    si.pWaitDstStageMask = &wait;
    si.commandBufferCount = 1;
    si.pCommandBuffers = &cmd;
    si.signalSemaphoreCount = 1;
    si.pSignalSemaphores = &presents[index];
    VK(vkQueueSubmit(queue, 1, &si, s.fence));
    VkPresentInfoKHR pi{VK_STRUCTURE_TYPE_PRESENT_INFO_KHR};
    pi.waitSemaphoreCount = 1;
    pi.pWaitSemaphores = &presents[index];
    pi.swapchainCount = 1;
    pi.pSwapchains = &swap;
    pi.pImageIndices = &index;
    status = vkQueuePresentKHR(queue, &pi);
    if (status == VK_ERROR_OUT_OF_DATE_KHR || status == VK_ERROR_SURFACE_LOST_KHR)
      reset();
    else if (status != VK_SUBOPTIMAL_KHR)
      VK(status);
  }
};
