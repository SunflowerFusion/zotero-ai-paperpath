# 来源与发布前检查

教师为本地 R8.5 multilingual-e5-base 及已训练 LoRA，学生使用部分教师输出和 OpenAlex 学科标签训练。XPI 内仅含学生参数、词表、分类树与推理程序。词表由训练文本的常见词项提取。未打包论文清单、摘要库、教师权重或训练脚本。

Python 运行库和 NumPy 来自项目已有的 Windows x64 运行环境。XPI 内 runtime/python/LICENSE_PYTHON.txt 和 runtime/python/Lib/site-packages/numpy-2.5.5.dist-info/licenses/ 提供 Python、NumPy 及关联组件许可。项目使用本地已有材料，未完成全部数据衍生物、词表、教师模型及随附 DLL 的公开分发授权核查。发布前应核对授权、作者署名及项目源码许可证。
