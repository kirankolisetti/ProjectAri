"""Bake Ari's supplied headshot and turntable into a bind-space colour atlas.

python3 character/bake_portrait.py headshot.png portrait-turn.mp4 --ffmpeg /path/to/ffmpeg
Requires Pillow and NumPy. Source coordinates below refer to the original 1672x941
still and the 1280x720 turn. The result contains only head and hair samples.
"""
import argparse
import io
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image

WIDTH, HEIGHT = 640, 768
LEVELS = [1.50, 1.56, 1.60, 1.635, 1.653, 1.6874, 1.721, 1.760, 1.780, 1.895, 1.92]
# Project each view at the physical hair crown, brow, eye, nose, lip and chin.
# The right profile has the nose pointing toward increasing image x.
VIEWS = {
    "front": (838, 2330, [833, 739, 669, 617, 588, 486, 423, 319, 270, 14, 0]),
    "left":  (605, 1715, [629, 544, 501, 469, 446, 375, 318, 260, 225, 14, 0]),
    "back":  (674, 1740, [619, 544, 507, 469, 440, 391, 337, 265, 231, 17, 0]),
    "right": (654, 1920, [664, 572, 522, 477, 448, 379, 322, 261, 222, 16, 0]),
    "blink": (641, 1745, [628, 552, 494, 465, 442, 374, 319, 251, 208, 10, 0]),
}
# Interior silhouette guides exclude room pixels at every elevation.
EDGES = {
    "front": [(0,786,852),(31,707,947),(86,644,1004),(157,610,1035),(234,602,1044),(308,625,1033),(363,628,1046),(410,636,1042),(456,652,1024),(500,691,989),(559,720,965),(602,733,947),(657,706,963),(725,710,959),(850,768,916)],
    "left": [(0,555,646),(37,484,744),(86,457,793),(138,448,811),(194,465,823),(239,451,827),(271,437,817),(300,418,803),(320,402,793),(345,427,778),(374,429,763),(401,431,751),(438,446,729),(455,486,733),(479,535,746),(510,558,721),(558,577,654),(663,604,629)],
    "back": [(0,613,713),(40,542,783),(90,509,823),(150,503,843),(204,509,845),(255,514,835),(307,526,837),(352,546,809),(389,555,763),(440,555,750),(492,530,739),(536,554,704),(650,612,659)],
    "right": [(0,581,692),(40,528,775),(87,478,829),(143,451,858),(195,449,854),(232,452,855),(264,465,846),(293,476,866),(325,490,897),(344,506,879),(374,528,853),(401,535,846),(435,539,831),(452,549,812),(477,531,729),(503,514,713),(550,538,690),(610,605,670),(667,633,659)],
    "blink": [(0,609,678),(49,530,739),(115,480,788),(181,466,808),(248,484,789),(303,483,795),(342,506,782),(394,549,742),(449,559,722),(487,539,748),(550,575,707),(640,624,662)],
}
# Top and bottom of the actual hair (per source column). Edge extension supplies
# strands at silhouette mismatches without introducing wallpaper or skin colour.
HAIR = {
    "front": [(602,151,312),(640,92,342),(674,70,240),(736,40,206),(805,24,171),(875,26,148),(940,39,152),(995,86,205),(1037,142,304)],
    "left": [(448,118,147),(472,66,164),(504,42,224),(542,26,276),(578,24,246),(614,24,232),(660,30,264),(701,53,340),(742,67,386),(787,101,369),(823,170,266)],
    "back": [(503,139,218),(530,88,298),(559,65,362),(590,42,385),(628,36,391),(668,30,392),(715,36,383),(758,56,365),(793,73,338),(824,109,257),(842,158,214)],
    "right": [(451,144,214),(481,94,297),(526,62,356),(563,45,388),(595,34,344),(627,29,256),(663,24,246),(702,25,293),(741,34,244),(777,48,189),(826,89,170),(857,134,165)],
}

# Stable skin patches below the jaw. The silhouette of a profile opens onto
# the window under the chin, so extending a whole photo row would bake it in.
NECK = {
    "front": (837, 64, 628, 738), "left": (632, 24, 455, 490),
    "back": (656, 50, 421, 476), "right": (634, 26, 454, 494),
    "blink": (641, 38, 456, 516),
}


def interval(values, guides):
    v = np.array(guides)
    return np.interp(values,v[:,0],v[:,1]), np.interp(values,v[:,0],v[:,2])


def tile(source, key, hair=False):
    px, scale, rows = VIEWS[key]
    x = px + ((np.arange(WIDTH)+.5)/WIDTH-.5)*.28*scale
    y = np.interp(1.92-(np.arange(HEIGHT)+.5)/HEIGHT*.42, LEVELS, rows)
    u,v = np.meshgrid(x,y)
    if hair:
        guide = HAIR[key]
        u = np.clip(u,guide[0][0],guide[-1][0])
        low,high = interval(u,guide)
        v = np.clip(v,low+5,high-6)
    else:
        low,high = interval(v,EDGES[key])
        u = np.clip(u,low+4,high-4)
        center, half, top, bottom = NECK[key]
        height = 1.92-(np.arange(HEIGHT)[:,None]+.5)/HEIGHT*.42
        neck = np.clip((1.659-height)/.018,0,1)
        neck = neck*neck*(3-2*neck)
        safe_x = center+half*np.tanh((u-center)/max(1,half*1.2))
        u = u*(1-neck)+safe_x*neck
        v = v*(1-neck)+np.clip(v,top,bottom)*neck
    # Bilinear resampling preserves the close-up's fine pores and brow hairs.
    source = np.asarray(source,dtype=np.float32)
    u = np.clip(u,0,source.shape[1]-2); v=np.clip(v,0,source.shape[0]-2)
    a,b=u.astype(int),v.astype(int)
    du,dv=(u-a)[...,None],(v-b)[...,None]
    rgb=(source[b,a]*(1-du)+source[b,a+1]*du)*(1-dv)+(source[b+1,a]*(1-du)+source[b+1,a+1]*du)*dv
    if hair:
        # Some source flyaways are thinner than a pixel. Extend dark strands
        # across their edge without carrying the bright room into the scalp.
        light = np.clip((np.max(rgb,axis=2)-83)/40,0,1)
        green = np.clip((rgb[:,:,1]-rgb[:,:,0]+2)/14,0,1)
        weight = np.maximum(light*light,green*light)[...,None]
        dark = np.clip(rgb.mean(axis=2,keepdims=True)*.23,13,36)*np.array([1.12,1.,.89])
        rgb = rgb*(1-weight)+dark*weight
    return np.clip(rgb,0,255).astype(np.uint8)


def frame(ffmpeg, source, time):
    b=subprocess.check_output([ffmpeg,"-v","error","-ss",str(time),"-i",str(source),
        "-frames:v","1","-c:v","png","-f","image2pipe","pipe:1"])
    return Image.open(io.BytesIO(b)).convert("RGB")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("portrait",type=Path);parser.add_argument("turn",type=Path)
    parser.add_argument("--ffmpeg",default="ffmpeg")
    opt=parser.parse_args()
    sources={"front":Image.open(opt.portrait).convert("RGB")}
    for name,t in [("left",8.20),("back",5.45),("right",2.68),("blink",.89)]:
        sources[name]=frame(opt.ffmpeg,opt.turn,t)
    if sources["front"].size!=(1672,941) or any(sources[k].size!=(1280,720) for k in ["left","back","right","blink"]):
        raise ValueError("Use the unscaled portrait and turnaround for this registration")
    atlas=Image.new("RGB",(WIDTH*5,HEIGHT*2))
    tiles={name:tile(im,name) for name,im in sources.items()}
    # Keep the high-resolution still everywhere except the moving eyelids.
    x,y=np.meshgrid(((np.arange(WIDTH)+.5)/WIDTH-.5)*.28,1.92-(np.arange(HEIGHT)+.5)/HEIGHT*.42)
    left=np.square((x+.034)/.025)+np.square((y-1.760)/.011)
    right=np.square((x-.040)/.025)+np.square((y-1.760)/.011)
    weight=np.clip((1.9-np.minimum(left,right))/.95,0,1)[...,None]
    tiles["blink"]=(tiles["front"]*(1-weight)+tiles["blink"]*weight).astype(np.uint8)
    for col,name in enumerate(VIEWS):
        atlas.paste(Image.fromarray(tiles[name]),(col*WIDTH,0))
        if name!="blink":
            atlas.paste(Image.fromarray(tile(sources[name],name,True)),(col*WIDTH,HEIGHT))
    atlas.save(Path(__file__).resolve().parents[1]/"assets"/"ari-portrait-turn.jpg",quality=92,subsampling=0,optimize=True)


if __name__=="__main__":
    main()
