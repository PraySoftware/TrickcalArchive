# 架构与兼容性

浏览器加载入口先检测 library.json，资源缺失时显示独立准备说明；完整包可用后进入 React 页面。播放器不依赖后端。

- audio-engine.ts：Tone.Player 与原生 AudioBufferSourceNode。循环在音频线程处理，原生 loopStart/loopEnd 或一次调度的有限时长不会由 ended 回调拼接。
- listening.ts / playback-features-model.ts：随机袋、实际前后历史、歌单、循环预算及浏览器数据验证。
- playback-tools.tsx：EQ、命名预设、播放历史和临时队列；只有成功的新曲目播放记入历史。
- scene-effects.tsx：按场景使用本地粒子图片；辉光为独立背景层。
- spine-stage.tsx / actors：延迟加载的 Pixi7/Spine4.1，按人物实例保存便装、动作和变换。
- spatial-editor.ts / placement-model.ts：按实际可见网格选择前景人物，原生指针捕获，直接移动／旋转／缩放，并在松手时保存。

下一首准备任务可被正式 load 复用；改变目标只取消既非当前歌曲又非新目标的任务。最多保留3首解码PCM，并保护当前与下一首。prefetch 不开始播放，不修改收藏歌单。临时队列先于原队列，完成后回到原歌单的锚点下一首；随机预测不提前消费随机袋。

EQ 为10段原生 peaking 滤波器（Q=1.4，±12dB），使用线性dB渐变，末端有限幅。UI 主线是通过控制点的增益曲线，不冒充滤波器叠加传递响应。隐藏控件后停止频谱绘制和进度刷新，但音乐继续。

PixiJS 固定7.4.3、Spine固定4.1.55，不能直接换成 Pixi8/Spine4.2 再复用当前骨骼。音频库为 Tone15.1.22，人物渲染层按需加载。播放器不承诺自动识别私有循环标记或消除素材自带静音；AB端点波形不连续时仍需用户调整。
