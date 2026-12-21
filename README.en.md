<img src="plugin/content/logo.png" width="88" alt="AI PaperPath">

# AI PaperPath 1.0.2

[简体中文](README.md) · **English**

AI PaperPath automatically files papers you save with the Zotero Connector into your existing collections. It uses the papers you’ve already organized to match new research across disciplines, even when the new paper and its closest references are in different languages.

**Windows x64 only** · Supports English and Chinese metadata · Chinese interface

[Download the Windows x64 installer (.xpi)](https://github.com/SunflowerFusion/zotero-ai-paperpath/releases/download/v1.0.2/AI-PaperPath-1.0.2-Windows-x64.xpi) · [Release notes and SHA-256 checksum](https://github.com/SunflowerFusion/zotero-ai-paperpath/releases/tag/v1.0.2) · [MIT license](LICENSE)

Built with **GPT-6.3 Astra**. A lightweight model bundled with the plugin runs classification offline on your computer. You don’t need a cloud account or an API key.

## Get started

1. Download the **.xpi** file above. The source code archives on the release page are for developers.
2. In Zotero, open **Tools → Plugins**. Select the gear icon, choose **Install Plugin From File**, and open the downloaded XPI.
3. Open **Tools → AI PaperPath** and select the checkbox at the top of the settings pane to enable automatic filing. Start with the first mode, **Conservative**.
4. Save a paper to **My Library** with the Zotero Connector. Leave the collection unspecified. After a few seconds, look for a red dot beside the destination collection. Open it to clear the dot, or check the activity log in settings.

Tested with Zotero 10.0.11 on Windows x64. The download is about 52 MB. The bundled runtime uses another 65 MB of disk space after first launch. If version 1.0.0 failed to install, download version 1.0.2 from [Releases](https://github.com/SunflowerFusion/zotero-ai-paperpath/releases).

## How filing works

### File existing papers on demand

Open **My Library → Unfiled Items** and click **匹配收藏夹** (Match collections) above the list. This works even with automatic filing off. The current mode applies.

- The button processes **all eligible papers in the current list**, including older papers. Selecting individual rows does not narrow the scope. Search first to limit the list.
- Click **停止匹配** (Stop) or leave Unfiled Items to stop. Completed assignments stay in place. Uncertain matches remain unfiled.
- Check the count in the toolbar and the red dots beside destination collections.

### Automatic filing

Automatic filing only processes new, unfiled bibliographic items saved through the browser to your personal library while the plugin is enabled. It skips existing items, group libraries, and papers you save directly to a collection.

For example, if a paper fits **Medical Imaging** but the evidence for **MRI** or **CT** is weak, the plugin can file it in **Medical Imaging**. If no collection is a good match, the paper stays in **Unfiled Items**. A collection name alone is insufficient to classify papers into an empty collection.

| Mode in settings | When to use it |
| --- | --- |
| **Conservative** (first option) | Choose this if avoiding incorrect matches matters most. More papers may stay unfiled. |
| **Relaxed** (second option) | Choose this if you want more papers filed automatically and are comfortable reviewing occasional mistakes. |

Both modes file papers without confirmation dialogs. Review the results periodically, especially for closely related topics or cross-language matches.

**To correct a match**, remove the paper from the suggested collection and place it in just one other collection. The plugin will give the corrected example priority in future matches. This changes the reference examples it uses locally, without retraining the model.

## Data and privacy

A local service processes metadata such as titles, abstracts, and tags over your computer’s loopback interface. The plugin stores item IDs, item keys, and collection IDs for the latest 4,096 automatic filings in local preferences. It excludes those original automatic placements from its reference examples.

Service files and logs are stored under `r87-ai` in your Zotero profile. When reporting a problem, keep your library, profile directory, service tokens, and unredacted logs private.

## Version, testing, and license

Version 1.0.2 uses the R9.3 classification model and decision rules. The repository includes the interface, inference code, and selected tests. The XPI includes model weights and a Python runtime. Rebuilding the model requires training data and an environment that are not included here.

The project source code is available under the [MIT license](LICENSE). Bundled third-party components retain their own licenses.

Further reading in Chinese: [Language evaluation](VALIDATION.md) · [Simulated library tests](VIRTUAL.md) · [Third-party components](THIRD_PARTY.md)
