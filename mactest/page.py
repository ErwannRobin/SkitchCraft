import sys
kind=sys.argv[1]; H=6000
def col(k):
    k%=125; return '#%02x%02x%02x'%tuple(round(63.75*v) for v in (k//25,k//5%5,k%5))
m=''.join(f'<i style="background:{col(k)}"></i>' for k in range(H//8))
import random; random.seed(3)
W="lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore".split()
t=''.join('<p>%d. %s</p>'%(i,' '.join(random.choice(W) for _ in range(random.randint(4,30)))) for i in range(110))
head='<div class=h>Sticky header</div>' if kind!='plain' else ''
extra='<div class=b>chat</div><div class=s>Side<br>bar<br>fixed</div>' if kind=='sticky' else ''
if kind=='anim': extra='<div class=a></div>'
print(f'''<!doctype html><meta charset=utf8><style>*{{margin:0;box-sizing:border-box}}body{{height:{H}px;overflow-x:hidden;font:15px Helvetica;position:relative;background:#fff}}
#m{{position:absolute;left:0;top:0;width:20px}}#m i{{display:block;height:8px}}#t{{position:absolute;left:40px;top:70px;width:420px;height:{H-90}px;overflow:hidden}}p{{margin:0 0 18px}}
.h{{position:fixed;top:0;left:20px;right:0;height:56px;background:rgba(255,255,255,.7);backdrop-filter:blur(8px);border-bottom:1px solid #999;z-index:3;font-size:24px}}
.b{{position:fixed;right:30px;bottom:20px;width:60px;height:60px;border-radius:30px;background:#06f;color:#fff}}.s{{position:fixed;left:500px;top:90px;width:90px;background:#eee}}
.a{{position:fixed;left:500px;top:120px;width:80px;height:80px;background:linear-gradient(90deg,red,blue);animation:r 1s linear infinite}}@keyframes r{{to{{transform:rotate(360deg)}}}}</style>
<div id=m>{m}</div>{head}<div id=t>{t}</div>{extra}''')
