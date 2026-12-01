# 换班视觉素材

`huanban.png` 是角色主图，保留透明通道；`huanban.ico` 包含 16、20、24、32、40、48、64、128、256 像素，供 Windows EXE 和快捷方式使用。安装器嵌入同一张 PNG，没有字体或外部图标依赖。

图像由内置 image_gen 工具生成，方向为「一只值班、一只犯困」的换班搭子，奶白与炭灰角色、鼠尾草绿配饰、细腻哑光材质、冷幽默表情，前方角色保留 `>_` 编程符号。不使用 OpenAI 官方商标。

生成提示：

> A witty, slightly absurd and beautifully crafted pair of tiny shift-worker creatures for a Codex account switcher called 换班: one alert ivory rounded-square code creature in front, one sleepy charcoal creature behind. Finely painted expressive eyes, subtle debossed >_ code mark, elegant editorial 3D illustration, meticulous edges, delicate matte porcelain / soft vinyl surfaces, warm ivory, charcoal, muted sage accents. Quiet dry humor and sophisticated indie app aesthetic. Compact centered silhouette, real transparent background. No app tile, environment, outer cast shadow, words, watermarks, sparkles, robot antennas, anime eyes or cheap glossy plastic.

`tools/build-brand-icon.py` 仅将主图按比例转换为 ICO，需 Pillow；构建 Windows 安装包时直接使用已提交的素材，无需 Python 或再次生成图片。
