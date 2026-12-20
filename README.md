# AI PaperPath 1.0

**AI PaperPath 1.0** 是一款专为 Zotero 打造的智能文献自动归类插件，支持中英文文献识别、跨学科分类及个人收藏习惯学习。

本项目使用 **GPT-6.3 Astra** 构建。文献分类采用本地部署的轻量化 AI 模型，无需联网、无需 API 密钥。

Built with **GPT-6.3 Astra**. Local automatic filing for new, unfiled Zotero Connector items. Windows x64 only. Classification runs offline.

[下载 Windows x64 安装包](https://github.com/SunflowerFusion/zotero-ai-paperpath/releases/download/v1.0.0/AI-PaperPath-1.0.0-Windows-x64.xpi) · [版本说明与 SHA-256](https://github.com/SunflowerFusion/zotero-ai-paperpath/releases/tag/v1.0.0) · [MIT License](LICENSE)

## 安装

1. 在仓库的 Releases 页面下载 Windows x64 版 XPI。源码压缩包不能直接安装。
2. 打开 Zotero 的工具 → 插件，点击齿轮，选择从文件安装插件，选中 XPI。
3. 打开工具 → AI PaperPath 设置，开启自动归类。建议先使用稳妥档。
4. 用浏览器 Connector 保存到“我的文库”。稍等片刻，查看收藏夹红点或设置中的归类记录。打开目标夹可清除红点。

已在 Zotero 10.0.11 测试。安装包约 51 MB，首次运行另展开约 65 MB。此版本请通过 Releases 手动更新。

## 归类范围

- 只处理开启后通过浏览器新保存到个人文库的未分类常规条目。跳过已指定收藏夹的文献、历史条目和群组库。
- 优先使用已有参考文献。细类不明确时可以归入父夹。证据不足时保留未分类。空夹无法单靠名称匹配。
- 稳妥档减少误归，宽松档提高覆盖。两档都直接写入收藏夹，不逐篇弹窗。请定期检查归类结果，尤其是跨语言和相近主题。
- 若归错，将条目从原夹移出并只放入一个正确的夹，下一次匹配将优先参考该纠正。

## 数据与隐私

插件通过本机回环服务处理标题、摘要和标签等题录信息。模型推理无需云端账户。插件在本地偏好中保留最近 4096 次自动归入的条目 ID、键和收藏夹 ID。服务文件和日志在 Zotero 配置目录的 r87-ai 下。提交问题时请勿上传个人文库、配置目录、服务令牌或未脱敏日志。

## 版本与测试

公开版 1.0.0 沿用 R9.3 的分类模型和算法。链接中的测试记录对应 R9.3。源码目录包含插件界面、推理代码和部分测试，模型权重及 Python 运行库随 XPI 提供。此仓库不含完整训练环境或训练数据，无法仅凭源码重建模型。

[语言测试](VALIDATION.md) · [虚拟文库测试](VIRTUAL.md) · [第三方组件](THIRD_PARTY.md)
