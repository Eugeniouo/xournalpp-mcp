"""Check the measured Windows Save As changes for the two public examples."""
import base64
from decimal import Decimal
import gzip
import xml.etree.ElementTree as ET


def page_tree(element):
    # Preserve child order, attribute values and text payloads. Compare numbers
    # exactly despite the differing serialization precision of the three writers.
    numbers = {'width', 'height', 'size', 'x', 'y', 'fill'}
    attrs = {k: tuple(map(Decimal, v.split())) if k in numbers else v
             for k, v in element.attrib.items()}
    content = element.text or ''
    if element.tag == 'stroke':
        content = tuple(map(Decimal, content.split()))
    elif element.tag != 'text':
        content = content.strip()
    return element.tag, attrs, content, tuple(map(page_tree, element))


def verify(source, output):
    with gzip.open(source) as f:
        original = ET.parse(f).getroot()
    with gzip.open(output) as f:
        saved = ET.parse(f).getroot()
    assert original.tag == saved.tag == 'xournal'
    assert saved.attrib == {**original.attrib, 'creator': 'xournalpp 1.3.8'}
    assert [e.tag for e in saved] == ['title', 'preview'] + ['page'] * len(original.findall('page'))
    assert saved.findtext('title') == 'Xournal++ document - see https://xournalpp.github.io/'
    assert base64.b64decode(saved.findtext('preview')).startswith(b'\x89PNG\r\n\x1a\n')
    for page, written in zip(original.findall('page'), saved.findall('page'), strict=True):
        for key, before, after in [('width', '595.275591', '595.27559'), ('height', '841.889764', '841.88976')]:
            assert Decimal(page.attrib[key]) == Decimal(before)
            page.set(key, after)
        for stroke in page.iter('stroke'):
            assert 'capStyle' not in stroke.attrib
            stroke.set('capStyle', 'round')
        assert page_tree(page) == page_tree(written), source
    print(output.name, 'title:', repr(original.findtext('title')), '->', repr(saved.findtext('title')),
          'ordered pages matched after the expected size and capStyle changes', flush=True)
