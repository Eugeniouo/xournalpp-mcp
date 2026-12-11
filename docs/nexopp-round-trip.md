# NeXopp JVM round-trip fidelity

NeXopp preserved the tested notebook content in both public MCP examples. The comparison parsed the decompressed XML before and after `Xopp.open` → `Xopp.save`. It checked ordered children, every attribute, numeric values as exact decimals, and decoded text. XML indentation, attribute order and decimal spelling were disregarded.

| Input | Observed before and after |
| --- | --- |
| Energy | One 595.275591 × 841.889764 page, plain solid background `#fcfcfaff`. All five named layers retained their names and order, with 86, 115, 286, 740 and 3 strokes respectively. All 1,066 fill attributes, all coordinates, widths and colors matched. |
| Circuits | Two pages of the same size, each with a plain white background, one unnamed layer, one pen stroke and one positioned text element. Stroke geometry and style, text payloads (including ×), font, size, position and color matched. |
| Synthetic probe | Two named layers, one filled pen stroke with three distinct widths, and positioned text containing an escaped ampersand. All matched. Neither public example exercises variable widths. |

Original SHA-256 values, checked again after the run on both the checkout files and isolated copies:

- Energy: `88e432b2b916e006d43bbc67d62a974d345258c388abe846d69cf2c0bdd9a49c`
- Circuits: `962f39e5b5f5e23533ffadb70e0f77c42b9c61a7a7494236083013992ca9dbbe`

On Linux x86-64, OpenJDK 21.0.13+9, Kotlin/JVM 2.0.20, JUnit 4.13.2, Hamcrest Core 1.3 and Python 3.12.14: direct compilation exited 0; JUnit passed 78 format/XML tests (exit 0); each save, semantic comparison and hash check exited 0. The upstream Android build wrapper (`scripts/build.sh testDebugUnitTest`) exited 1 because its shared toolchain at `/data/android` was absent. The commands below exercise the upstream JVM source directly. The real-notebook test was excluded to keep the input scope to public examples and test fixtures. The following sections cover Linux rendering, the published Android APK and the native Windows GUI. The original Energy and Circuits files retained the SHA-256 values recorded above.

## Reproduce in Bash

Use an empty temporary directory with Git, curl, unzip, Java 21, Python 3 and gzip. All generated files stay outside both checkouts.

```bash
set -eu
git clone -q https://github.com/Eugeniouo/xournalpp-mcp mcp
git -C mcp checkout -q --detach f21321ad12d06079b86bc749e26b1227b3affb1b
git clone -q https://github.com/bamonroe/NeXopp nexopp
git -C nexopp checkout -q --detach bc7d9a5982e9c0db49608f2165c37aee83f6b0ba
curl -fsSL https://github.com/JetBrains/kotlin/releases/download/v2.0.20/kotlin-compiler-2.0.20.zip -o kotlin.zip
unzip -q kotlin.zip
maven=https://repo.maven.apache.org/maven2
curl -fsSL "$maven/junit/junit/4.13.2/junit-4.13.2.jar" -o junit.jar
curl -fsSL "$maven/org/hamcrest/hamcrest-core/1.3/hamcrest-core-1.3.jar" -o hamcrest.jar

cat > Run.kt <<'KT'
import com.nexopp.format.Xopp
import java.io.File
fun main(args: Array<String>) {
    val document = File(args[0]).inputStream().use { Xopp.open(it) }
    File(args[1]).outputStream().use { Xopp.save(document, it) }
}
KT
n=$PWD/nexopp/app/src
p=$n/main/java/com/nexopp
kotlinc/bin/kotlinc "$p/format" "$p/render/"{Pixmap,Pdf}BackgroundDomain.kt \
  "$p/io/"{PdfStore,StoreFiles,ScratchDir}.kt "$n/test/java/com/nexopp/format" \
  Run.kt -cp junit.jar:hamcrest.jar -d codec.jar
cp="codec.jar:kotlinc/lib/kotlin-stdlib.jar:junit.jar:hamcrest.jar:$n/test/resources"
tests=$(cd "$n/test/java" && find com/nexopp/format -name '*Test.kt' \
  ! -name RealFileRoundTripTest.kt | sed 's|/|.|g;s|.kt$||')
java -cp "$cp" org.junit.runner.JUnitCore $tests

cp mcp/examples/{energy,circuits}.xopp .
cat > probe.xml <<'XML'
<xournal creator="Xournal++" fileversion="4"><title>Probe</title><page width="100" height="100"><background type="solid" color="#ffffffff" style="plain"/><layer name="Ink"><stroke tool="pen" color="#123456ff" width="1 2 3" fill="128">1 2 3 4 5 6</stroke></layer><layer name="Text"><text font="Sans" size="12" x="7" y="8" color="#000000ff">A &amp; B</text></layer></page></xournal>
XML
gzip -nc probe.xml > probe.xopp
sha256sum mcp/examples/{energy,circuits}.xopp {energy,circuits,probe}.xopp > before
cat > compare.py <<'PYTHON'
from decimal import Decimal
import gzip, sys, xml.etree.ElementTree as ET

def numbers(value):
    return tuple(map(Decimal, value.split()))

def tree(e):
    attrs = {k: numbers(v) if k in {'width','height','size','x','y','fill'} else v
             for k, v in e.attrib.items()}
    value = e.text or ''
    if e.tag == 'stroke':
        value = numbers(value)
    elif e.tag not in {'text','title'}:
        value = value.strip()
    return e.tag, attrs, value, tuple(map(tree, e))

def read(path):
    with gzip.open(path) as source:
        return tree(ET.parse(source).getroot())

assert read(sys.argv[1]) == read(sys.argv[2]), sys.argv[1]
PYTHON
for name in energy circuits probe; do
  java -cp "$cp" RunKt "$name.xopp" "$name.saved.xopp"
  python3 compare.py "$name.xopp" "$name.saved.xopp"
done
sha256sum -c before
```

## Linux desktop renderer

Xournal++ 1.3.8 (`938bdb8d`, official x86_64 AppImage, Debian 13) produced identical pixels before and after the pinned NeXopp save on every page tested. The MCP server at `c2092b92bbcf92bda49ecf689c2f38976fbe70a7` ran on Node 24.22.3. Its two public example hashes still matched the values above. This run reused the three saved notebooks from the JVM experiment.

| Notebook | Page | PNG dimensions | Pixels differing from top-left background | Pixels changed by save |
| --- | ---: | --- | ---: | ---: |
| Energy | 1 | 1555 × 2199 | 1,166,324 | 0 |
| Circuits | 1 | 1555 × 2199 | 15,395 | 0 |
| Circuits | 2 | 1555 × 2199 | 4,519 | 0 |
| Synthetic probe | 1 | 1600 × 1600 | 25,697 | 0 |

The ordered XML check above passed for all three pairs. Through MCP stdio, eight `read_page` calls returned PNGs. Page number, page count, dimensions and typed text matched for each pair. All eight direct desktop CLI exports also matched their corresponding MCP previews pixel for pixel, including alpha. The native check covers PNG rendering on Linux at the sizes shown. All comparisons and before/after input checksum checks exited 0.

### Reproduce the desktop comparison

Start in the isolated fixture directory from the JVM instructions, with the six notebooks and `compare.py`. Use Python 3 with Pillow (tested with 13.0.0). The pixel counts below use the same export arguments as MCP's `read_page`.

```bash
set -eu
curl -fsSL https://github.com/xournalpp/xournalpp/releases/download/v1.3.8/xournalpp-1.3.8-x86_64.AppImage -o Xournalpp
echo 'fda3587ace5504275a227d4013ba5da0988bac52be281d04a4040e5e1abd5682  Xournalpp' | sha256sum -c -
chmod +x Xournalpp
./Xournalpp --appimage-extract > /dev/null
fixtures=$PWD
renderer=$PWD/squashfs-root/usr/bin/xournalpp
out=$(mktemp -d)
sha256sum {energy,circuits,probe}{,.saved}.xopp > "$out/before"
for name in energy circuits probe; do
  python3 compare.py "$name.xopp" "$name.saved.xopp"
  pages=1; width=1555
  if [[ $name == circuits ]]; then pages=2; fi
  if [[ $name == probe ]]; then width=1600; fi
  for page in $(seq "$pages"); do
    for suffix in '' .saved; do
      "$renderer" --create-img="$out/$name$suffix-$page.png" --export-range="$page" \
        --export-png-width="$width" "$name$suffix.xopp"
    done
    python3 - "$out/$name-$page.png" "$out/$name.saved-$page.png" <<'PYTHON'
import sys
from PIL import Image, ImageChops
a, b = [Image.open(path).convert("RGBA") for path in sys.argv[1:]]
assert a.size == b.size
background = a.getpixel((0, 0))
foreground = sum(px != background for px in a.getdata())
changed = sum(any(px) for px in ImageChops.difference(a, b).getdata())
print(sys.argv[1], a.size, foreground, changed)
assert foreground and changed == 0
PYTHON
  done
done
sha256sum -c "$out/before"
```

To repeat the MCP comparison, keep the Bash variables above, build the MCP checkout at the Linux test commit, and run the following from that checkout. Use an empty notebook root containing the six test files.

```bash
mkdir "$out/notes"
cp "$fixtures"/{energy,circuits,probe}{,.saved}.xopp "$out/notes/"
npm ci && npm run build
node --input-type=module - "$out" "$renderer" <<'JS'
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
const [dir, binary] = process.argv.slice(2);
const client = new Client({name: 'round-trip', version: '1'});
await client.connect(new StdioClientTransport({ command: process.execPath, args:
  ['dist/cli.js', '--root', dir + '/notes', '--xournal', binary, '--bridge-dir', dir + '/bridge'] }));
try {
  for (const [name, pages] of [['energy', 1], ['circuits', 2], ['probe', 1]]) {
    for (let page = 1; page <= pages; page++) {
      let first;
      for (const suffix of ['', '.saved']) {
        const stem = name + suffix;
        const result = await client.callTool({name: 'read_page', arguments: {notebook: '1:' + stem + '.xopp', page}});
        const {notebook, ...metadata} = result.structuredContent;
        assert.equal(metadata.pages, pages);
        assert.equal(metadata.imageAvailable, true, metadata.imageError);
        if (suffix) assert.deepEqual(metadata, first);
        first = metadata;
        const image = result.content.find(part => part.type === 'image');
        assert.equal(image.mimeType, 'image/png');
        writeFileSync(dir + '/mcp-' + stem + '-' + page + '.png', Buffer.from(image.data, 'base64'));
      }
    }
  }
} finally { await client.close(); }
JS
python3 - "$out" <<'PYTHON'
from pathlib import Path
from PIL import Image
import sys
files = list(Path(sys.argv[1]).glob('mcp-*.png'))
assert len(files) == 8
for path in files:
    a, b = [Image.open(p).convert('RGBA') for p in (path, path.with_name(path.name[4:]))]
    assert a.size == b.size and a.tobytes() == b.tobytes(), path
PYTHON
```

## Android emulator and the published APK

The published [NeXopp v1.0.0 APK](https://github.com/bamonroe/NeXopp/releases/tag/v1.0.0) corresponds to tag `c9adf3bbafa54d1cfc77d4bf5b1abcd0d21230ba`. It predates the JVM commit tested above. On Android 8.0 (API 26, default x86 image rev 1), the app opened public notebooks through the system file picker and saved disposable copies.

On Save, the APK replaced Energy’s title `Energy` and Circuits’ title `Notebook` with `Xournal++ document - see https://xournalpp.github.io/`. Comparing the entire ordered XML after substituting just the original title gave exact semantic equality for both files. Direct Linux Xournal++ exports of the Android-saved files differed from the original previews by **0 RGBA pixels on all three pages** at 1555 × 2199. The original files retained the SHA-256 values above. This title loss occurs in the released Android app; the separately tested JVM revision preserved both titles.

Before Save and after reopening each saved copy from Downloads with cleared test-app data, `adb exec-out screencap -p` captured the initial viewport at 720 × 1280 (240 dpi). The same canvas crop, Pillow box `(100, 180, 720, 1280)`, had **0 of 682,000 RGB pixels changed** for Energy and **0 of 682,000** for Circuits. This covers the visible region at the initial zoom. The Linux comparison above covers both complete Circuits pages.

### Reproduce the title change

Use an empty emulator Downloads folder. With Android SDK Emulator 37.3.10 and Platform Tools 37.0.3, the Linux host ran an API 26 AVD using software CPU and GPU emulation. The working launch options were `ANDROID_I_WANT_MY_TCG=yes emulator -avd Issue10 -no-window -no-audio -no-snapshot -no-boot-anim -accel off -gpu swiftshader -feature -GLDMA -memory 1536`.

```bash
set -eu
curl -fsSL https://github.com/bamonroe/NeXopp/releases/download/v1.0.0/xopp-1.0.0.apk -o NeXopp.apk
echo 'f2f54a7795ca27828067cc0fc6b6684b6d4096a33f98b90d2816d7b346c20ad7  NeXopp.apk' | sha256sum -c -
adb install NeXopp.apk
cat > title.xml <<'XML'
<xournal creator="Xournal++" fileversion="4"><title>Keep me</title><page width="100" height="100"><background type="solid" color="#ffffffff" style="plain"/><layer/></page></xournal>
XML
gzip -nc title.xml > title.xopp
for n in energy circuits title; do adb push "$n.xopp" "/sdcard/Download/$n.xopp"; done
adb shell am start -W -n com.xopp.android/.MainActivity
```

Use **Menu → Open → Downloads** to open each file. For Energy and Circuits choose **Menu → Save**. For the minimal title fixture choose **Menu → Save As… → Original (gzip)** and save as `document.xopp` in Downloads. This changed `Keep me` to the same default title and preserved all other compared values. Pull the saved files under new local names. From the fixture directory above:

```bash
for n in energy circuits; do adb pull "/sdcard/Download/$n.xopp" "$n.android.xopp"; done
adb pull /sdcard/Download/document.xopp title.android.xopp
python3 - <<'PYTHON'
import gzip, subprocess, tempfile
from xml.etree import ElementTree as ET
for name in ('energy', 'circuits', 'title'):
    with gzip.open(name + '.xopp') as f:
        original_title = ET.parse(f).findtext('title')
    with gzip.open(name + '.android.xopp') as f:
        saved = ET.parse(f)
    print(name, original_title, '->', saved.findtext('title'))
    assert saved.findtext('title') == 'Xournal++ document - see https://xournalpp.github.io/'
    saved.find('title').text = original_title
    with tempfile.NamedTemporaryFile() as copy:
        with gzip.open(copy.name, 'wb') as f:
            saved.write(f, encoding='utf-8')
        subprocess.run(['python3', 'compare.py', name + '.xopp', copy.name], check=True)
PYTHON
```

## Windows native editor

On a disposable GitHub-hosted **Windows Server 2025** desktop (build 26100), the official Xournal++ 1.3.8 AMD64 portable editor opened Energy and both Circuits pages from both the public originals and the Android-saved bytes. Each pair was opened at the same maximized window size and zoom. For all three pairs, the full native PNG exports (1555 × 2199) differed by **0 RGB pixels** and the visible canvas crops (520 × 486) differed by **0 RGB pixels**. The two Circuits pages had distinct images and visible text. This check covers the hosted Windows desktop. Windows 11 and physical tablet input were outside its scope.

**Save As** in the GTK window wrote four disposable notebooks. For each example, the original and Android input produced identical decompressed Windows XML in the evidence run. Compared with the inputs:

- The original titles `Energy` and `Notebook` became `Xournal++ document - see https://xournalpp.github.io/`. Both Android saves already carried that title. The Windows writer set the creator to `xournalpp 1.3.8` and added a PNG preview.
- Page dimensions changed from 595.275591 × 841.889764 to 595.27559 × 841.88976 points. Every stroke gained an explicit `capStyle="round"`.
- All other ordered page content matched, including backgrounds, layer names, coordinates, widths, colors, fills, and positioned text. The public source bytes retained the hashes recorded above.

The [Windows acceptance workflow](../.github/workflows/nexopp-windows.yml) runs on pull requests touching its harness. It rebuilds the two temporary Android inputs using the isolated release codec and verifies each file against the SHA-256 measured on the emulator. On Windows it verifies the official editor archive, runs the [GUI driver](../test/nexopp/windows.py) and checks the four [Save As outputs](../test/nexopp/check_save.py). The run artifact contains six full window captures, six exports and four saved notebooks. [Windows evidence run](https://github.com/Eugeniouo/xournalpp-mcp/actions/runs/48808879237)
