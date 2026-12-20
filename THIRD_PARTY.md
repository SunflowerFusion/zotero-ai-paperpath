# AI PaperPath 第三方组件与来源

AI PaperPath 自有源代码采用 MIT 许可证。随附的第三方组件分别沿用其原有许可。

- 分类器使用本地蒸馏学生模型，训练参考 [multilingual-e5-base](https://huggingface.co/intfloat/multilingual-e5-base) 及本地 LoRA 教师输出、OpenAlex 学科标签。安装包不含教师权重、原始题录库或论文摘要库。
- XPI 内 assets/licenses/ 收录项目许可证及 Python、Tcl/Tk、libffi、bzip2、libzlib、XZ、Zstandard、Microsoft VC 运行库与 UCRT 的许可材料。OpenSSL 3.5.7、Expat 2.8.2 和 SQLite 3.53.2 的声明取自对应版本上游仓库。
- NumPy、OpenBLAS 及 packaging 等组件的许可文件保留在 runtime/python/Lib/site-packages/ 各自的 dist-info 目录中。
- 上述清单记录组件来源，不代表对训练数据衍生物及第三方二进制再分发权完成独立法律审查。
