"""Regenerate the two static lighting textures after moving walls or furniture.

Run with Python 3 and Pillow. Node 20+ and a C++17 compiler must be on PATH.
The shipped game loads the compressed textures directly.
"""
from pathlib import Path
import os
import subprocess
import tempfile

from PIL import Image, ImageFilter

HERE = Path(__file__).resolve().parent


def compress(work):
    for name, extension, softness in [('occlusion','pgm',.7), ('bounce','ppm',1.25)]:
        image = Image.open(work / f'{name}.{extension}').filter(ImageFilter.GaussianBlur(softness))
        image.save(HERE / f'{name}.jpg', quality=92, subsampling=0, optimize=True)


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        subprocess.run(['node', str(HERE/'export-scene.cjs'), temp], check=True)
        subprocess.run([os.environ.get('CXX','c++'), '-O3', '-std=c++17',
                        str(HERE/'bake.cpp'), '-o', str(work/'baker')], check=True)
        subprocess.run([str(work/'baker'), temp], check=True)
        compress(work)
