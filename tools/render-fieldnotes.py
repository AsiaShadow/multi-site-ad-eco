"""Optional authoring tool. The shipped MP4s and poster frames need no Python at runtime.
Use Pillow, numpy and imageio-ffmpeg, from the repository root.
"""
from pathlib import Path
from math import sin, cos, pi, exp
from functools import lru_cache
import random, subprocess, imageio_ffmpeg, numpy as np
from PIL import Image, ImageDraw, ImageFont

out=Path('reels/frontend/public/media')
w,h=960,540
palettes=[
 '090e19 1c3944 14e4be ffea6a','160921 493049 fa486f ffd69c','11182b 223b70 91cfff ffa22f','171f27 235846 ccf874 ffffff','130f23 462969 b696ff ff987d',
 '141232 4b4277 ff976e ffeab9','021f2c 146594 4fc5e6 ffb453','481444 a04a79 ffaf85 fde0be','132938 287077 78c6a3 ffeeab','080d22 3d5c91 9eaee6 e4f6ff']
@lru_cache(None)
def font(size,bold=True):
    return ImageFont.truetype('C:/Windows/Fonts/msyh'+('bd' if bold else '')+'.ttc',size)
def label(pos,txt,size,clr='#ffffff',bold=True,anchor='lm'):
    d.text(pos,txt,font=font(size,bold),fill=clr,anchor=anchor)
def point(x,y,r,color):
    d.ellipse((x-r,y-r,x+r,y+r),fill=color)
def rgb(hexcode):return np.array(list(bytes.fromhex(hexcode)))
def blend(a,b,f):return tuple((a*(1-f)+b*f).astype(int))
def ridges(x,z):return sin(x*.012+z)*26+sin(x*.027-z)*12+sin(x*.059+z)*4+sin(x*.002+z)*40
for i,line in enumerate(Path('tools/fieldnotes.txt').read_text('utf8').splitlines()):
    title,topic,*body=line.split('|')
    group,k=divmod(i,10)
    name='motion-%02d'%(i+1)
    if (out/(name+'.mp4')).exists():continue
    a,b,c,e=map(rgb,palettes[(k+group*2)%5+(5 if group>=2 else 0)].split())
    ink=tuple(c);sun=tuple(e)
    yy,xx=np.ogrid[:h,:w]
    f=np.exp(-(((xx-680)/520)**2+((yy-244)/230)**2))[:,:,None]
    grid=(np.random.default_rng(i).normal(0,1.4,(h,w,1)))
    backdrop=Image.fromarray(np.clip(a+(b-a)*f+grid,0,255).astype('uint8'))
    rng=random.Random(i+44)
    stars=[(rng.randrange(960),rng.randrange(360),rng.random()*1.5) for _ in range(105)]
    cmd=[imageio_ffmpeg.get_ffmpeg_exe(),'-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','960x540','-r','18','-i','-','-an','-vcodec','libx264','-threads','3','-preset','veryfast','-crf','23','-pix_fmt','yuv420p','-movflags','+faststart',str(out/(name+'.tmp.mp4'))]
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    for frame in range(18*15):
        t=frame/18
        u=2*pi*t/15
        im=backdrop.copy()
        d=ImageDraw.Draw(im)
        if group==0:
            center=620
            for j in range(7):
                r=102+13*j
                d.rounded_rectangle((center-122-r,250-r,center+122+r,250+r),r,outline=blend(b,c,.33 if j%2 else .75),width=2)
            def track(z,r):
                length=244*2+2*pi*r
                q=(z%1)*length
                if q<244:return center-122+q,250-r
                q-=244
                if q<pi*r:return center+122+r*sin(q/r),250-r*cos(q/r)
                q-=pi*r
                if q<244:return center+122-q,250+r
                q-=244
                return center-122-r*sin(q/r),250+r*cos(q/r)
            for j in range(2):
                r=110+j*51
                z=t*(.14+.017*(k%4))*(1 if j==0 else [.8,.65,.85,.86,.7+t*.035,1,.67,.96,.91,-1][k])+([0,0,0,.12,0,0,.2,.04,.08,0][k] if j else 0)
                for p in range(40,0,-1):
                    x,y=track(z-p*.0029,r)
                    point(x,y,5,blend(b,c if j else e,1-p/42))
                x,y=track(z,r)
                point(x,y,11,ink if j else sun);point(x,y,5,(255,255,255))
            for p in range(9):d.line((498+p*5,70,498+p*5,145),fill='white',width=2)
            label((620,239),('%02d'%int(t))+' . '+str(frame%18).zfill(2),52,sun,anchor='mm')
            label((620,296),'L A P   /   %02d'%(1+int(t/5)),16,ink,anchor='mm')
        elif group==1:
            for y in range(105,445,35):d.line((310,y,945,y),fill=blend(b,c,.15))
            for x in range(310,947,35):d.line((x,105,x,430),fill=blend(b,c,.11))
            for j in range(10):
                pts=[]
                for x in range(300,951,3):
                    v=(x-300)/650
                    phase=v*2*pi*(2+k%3)-3*t+j*.09
                    z=[sin(phase+v*u*2),sin(phase)*(.55+.45*cos(u)),sin(phase)*(1 if j<5 else -1),sin(phase)*cos(v*7-t),sin(phase)*.62+.35*sin(2*phase),sin(phase)*exp(-120*(v-.3-.15*(j>4))**2),sin(phase)*sin(v*pi),sin(phase*1.5),max(-.65,min(.65,1.4*sin(phase))),sin(phase+j*.19)][k]
                    pts.append((x,260+z*118+(j-5)*4))
                col=blend(c,e,j/10)
                d.line(pts,fill=col,width=3 if j==5 else 1)
                if j==5:
                    for x,y in pts[::13]:point(x,y,4,sun)
            label((920,83),'SIGNAL   /   %02d'%(k+1),16,sun,anchor='rm')
        else:
            for x,y,r in stars:
                if group==3 and k==7:
                    rr=((x-655)**2+(y-220)**2)**.5
                    if rr<245:d.arc((655-rr,220-rr,655+rr,220+rr),x+t*4,x+t*4+15,fill=ink,width=1)
                else:point(x,y,r,blend(b,e,.42))
            sx=675+90*sin(u/2+k);sy=181+34*sin(u+k)
            for m in range(12,0,-1):
                point(sx,sy,64+m*4,blend(b,e,.035*(13-m)))
            point(sx,sy,64,sun)
            for j in range(5):
                col=blend(c,a,.1+j*.208)
                pts=[(x,266+43*j+ridges(x+t*(j+1)*6,k+1.6*j)+(x-700)*(.08 if k%2 else -.046)) for x in range(-5,970,3)]
                d.polygon(pts+[(970,540),(-5,540)],fill=col)
                if j==1:d.line(pts,fill=blend(c,e,.48),width=2)
            if group==2:
                pad=40+int(32*sin(u))
                for x,dx in [(372+pad,1),(939-pad,-1)]:
                    for y,dy in [(86,1),(427,-1)]:d.line((x+dx*20,y,x,y,x,y+20*dy),fill='white',width=3)
                for z in [1/3,2/3]:
                    x=372+pad+(567-pad*2)*z
                    d.line((x,86,x,427),fill=blend(c,e,.4))
                    d.line((372+pad,86+341*z,939-pad,86+341*z),fill=blend(c,e,.4))
            elif k!=7:
                pts=[(388+4*j,385-j*1.25+sin(j*.081+k)*24) for j in range(130)]
                d.line(pts,fill=blend(c,a,.25),width=2)
                end=int(t*8.5)+1
                d.line(pts[:end+1],fill=sun,width=4)
                point(*pts[end],8,sun)
        im.paste(tuple(a),(0,0,465,h),Image.fromarray(np.tile(np.clip((465-np.arange(465))*.85,0,232).astype('uint8'),(h,1))))
        label((48,58),'FIELD NOTES     /     %02d'%(i+1),18,sun)
        label((48,151),['运动几何','听见波形','镜头笔记','山野观察'][group],23,ink)
        cut=(len(title)+1)//2 if len(title)>6 else len(title)
        label((43,225),title[:cut],52)
        label((43,292),title[cut:],52)
        label((48,370),'—   '+topic,21,sun)
        if frame==32:
            im.save(out/(name+'.jpg'),quality=89)
        d.rounded_rectangle((34,449,926,515),radius=17,fill=blend(a,b,.20))
        step=frame//90
        label((68,482),str(step+1).zfill(2),23,ink)
        label((126,482),body[step],26)
        d.rectangle((0,535,w*(frame+1)/270,540),fill=sun)
        proc.stdin.write(im.tobytes())
    proc.stdin.close()
    if proc.wait()!=0:raise RuntimeError(name)
    (out/(name+'.tmp.mp4')).replace(out/(name+'.mp4'))
    print(name,flush=True)
