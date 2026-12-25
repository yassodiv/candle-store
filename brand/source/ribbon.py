import math
def spline(ts,ys):
    n=len(ts)
    if n==2: 
        m=[0,0]
    else:
        h=[ts[i+1]-ts[i] for i in range(n-1)]
        a=[0]*n;b=[1]*n;c=[0]*n;d=[0]*n
        for i in range(1,n-1):
            a[i]=h[i-1];b[i]=2*(h[i-1]+h[i]);c[i]=h[i]
            d[i]=6*((ys[i+1]-ys[i])/h[i]-(ys[i]-ys[i-1])/h[i-1])
        for i in range(1,n):
            w=a[i]/b[i-1];b[i]-=w*c[i-1];d[i]-=w*d[i-1]
        m=[0]*n;m[-1]=d[-1]/b[-1]
        for i in range(n-2,-1,-1): m[i]=(d[i]-c[i]*m[i+1])/b[i]
    def f(t):
        i=0
        while i<n-2 and t>ts[i+1]: i+=1
        h=ts[i+1]-ts[i];A=(ts[i+1]-t)/h;B=1-A
        return A*ys[i]+B*ys[i+1]+((A**3-A)*m[i]+(B**3-B)*m[i+1])*h*h/6
    return f
def mono(ts,ys):
    n=len(ts);s=[(ys[i+1]-ys[i])/(ts[i+1]-ts[i]) for i in range(n-1)]
    m=[0]*n
    for i in range(1,n-1): m[i]=0 if s[i-1]*s[i]<=0 else 2*s[i-1]*s[i]/(s[i-1]+s[i])
    def f(t):
        i=0
        while i<n-2 and t>ts[i+1]: i+=1
        h=ts[i+1]-ts[i];u=(t-ts[i])/h
        return (2*u**3-3*u*u+1)*ys[i]+(u**3-2*u*u+u)*h*m[i]+(3*u*u-2*u**3)*ys[i+1]+(u**3-u*u)*h*m[i+1]
    return f
def bez(P,widths,n=1200):
    """cubic Bezier chain (list of 4-pt segs flattened: p0,c,c,p,c,c,p..) -> dense pts; widths=[(frac,width)]"""
    segs=(len(P)-1)//3;out=[]
    for s in range(segs):
        a,b,c,d=P[3*s:3*s+4]
        for k in range(n//segs+(s==segs-1)):
            t=k/(n//segs);u=1-t
            out.append((u**3*a[0]+3*u*u*t*b[0]+3*u*t*t*c[0]+t**3*d[0],u**3*a[1]+3*u*u*t*b[1]+3*u*t*t*c[1]+t**3*d[1]))
    return out
def knots(P,n=1200):
    ts=[0]
    for a,b in zip(P,P[1:]): ts.append(ts[-1]+math.dist(a,b)**.75)
    fx=spline(ts,[p[0] for p in P]);fy=spline(ts,[p[1] for p in P])
    return [(fx(ts[-1]*k/n),fy(ts[-1]*k/n)) for k in range(n+1)]
def ribbon(pts,widths,segs=26):
    """pts dense centreline -> filled outline of cubic Beziers with round ends. widths by arc fraction."""
    L=[0]
    for a,b in zip(pts,pts[1:]): L.append(L[-1]+math.dist(a,b))
    T=L[-1];w0=mono([x[0] for x in widths],[x[1]/2 for x in widths])
    G=[(i/20*.16,math.exp(-.5*(i/20*.16/.07)**2)) for i in range(-20,21)];gs=sum(g for _,g in G)
    def W0(t): return 2*w0(0)-w0(-t) if t<0 else 2*w0(1)-w0(2-t) if t>1 else w0(t)
    def w(t): return sum(g*W0(t+o) for o,g in G)/gs
    j=0
    def at(s):
        lo,hi=0,len(L)-1
        while hi-lo>1:
            m=(lo+hi)//2
            if L[m]<=s: lo=m
            else: hi=m
        u=(s-L[lo])/((L[hi]-L[lo]) or 1)
        return tuple(pts[lo][k]+(pts[hi][k]-pts[lo][k])*u for k in (0,1))
    e=T/400
    def side(s,sg):
        p=at(s);a=at(max(0,s-e));b=at(min(T,s+e));dx,dy=b[0]-a[0],b[1]-a[1];l=math.hypot(dx,dy)
        r=w(s/T);return (p[0]-sg*dy/l*r,p[1]+sg*dx/l*r)
    def run(sg):
        S=[T*k/segs for k in range(segs+1)];h=T/segs;Q=[]
        P=[side(s,sg) for s in S];D=[]
        for s in S:
            a,b=max(0,s-e*2),min(T,s+e*2);p,q=side(a,sg),side(b,sg);D.append(((q[0]-p[0])/(b-a),(q[1]-p[1])/(b-a)))
        for i in range(segs):
            Q.append(((P[i][0]+D[i][0]*h/3,P[i][1]+D[i][1]*h/3),(P[i+1][0]-D[i+1][0]*h/3,P[i+1][1]-D[i+1][1]*h/3),P[i+1]))
        return P[0],Q
    p0,A=run(1);q0,B=run(-1)
    F=lambda *q:' '.join('%.1f %.1f'%x for x in q)
    d='M'+F(p0)+''.join('C'+F(*c) for c in A)
    def cap(p,q,dr):  # half circle p->q bulging in dr
        r=math.dist(p,q)/2;k=.5523*r;m=((p[0]+q[0])/2+dr[0]*r,(p[1]+q[1])/2+dr[1]*r)
        n=((q[0]-p[0])/2/r,(q[1]-p[1])/2/r)
        return 'C'+F((p[0]+dr[0]*k,p[1]+dr[1]*k),(m[0]-n[0]*k,m[1]-n[1]*k),m)+'C'+F((m[0]+n[0]*k,m[1]+n[1]*k),(q[0]+dr[0]*k,q[1]+dr[1]*k),q)
    def dirn(a,b):
        l=math.dist(a,b);return((b[0]-a[0])/l,(b[1]-a[1])/l)
    d+=cap(A[-1][2],B[-1][2],dirn(at(T-e),at(T)))
    # reverse B
    pts2=[q0]+[x for c in B for x in c];pts2=pts2[::-1]
    for i in range(0,len(pts2)-1,3): d+='C'+F(*pts2[i+1:i+4])
    d+=cap(q0,p0,dirn(at(e),at(0)))+'Z'
    return d
def bbox(ds,circ=()):
    import re
    X=[];Y=[]
    for d in ds:
        n=[float(v) for v in re.findall(r'-?\d+\.?\d*',d)];q=list(zip(n[::2],n[1::2]));p=q[0]
        for i in range(1,len(q),3):
            a,b,c=q[i:i+3]
            for k in range(9):
                t=k/8;u=1-t
                X.append(u**3*p[0]+3*u*u*t*a[0]+3*u*t*t*b[0]+t**3*c[0]);Y.append(u**3*p[1]+3*u*u*t*a[1]+3*u*t*t*b[1]+t**3*c[1])
            p=c
    for x,y,r in circ: X+=[x-r,x+r];Y+=[y-r,y+r]
    return min(X),min(Y),max(X),max(Y)
def smooth(pts,sigma=30,step=4):
    """resample by arc length and gaussian-smooth so curvature is continuous; ends reflected to stay put"""
    L=[0]
    for a,b in zip(pts,pts[1:]): L.append(L[-1]+math.dist(a,b))
    n=int(L[-1]/step);R=[];j=0
    for k in range(n+1):
        s=L[-1]*k/n
        while j<len(L)-2 and L[j+1]<s: j+=1
        u=(s-L[j])/((L[j+1]-L[j]) or 1);R.append((pts[j][0]+(pts[j+1][0]-pts[j][0])*u,pts[j][1]+(pts[j+1][1]-pts[j][1])*u))
    m=int(3*sigma/step);g=[math.exp(-.5*(i*step/sigma)**2) for i in range(-m,m+1)];G=sum(g)
    def P(i):
        if i<0: a,b=R[0],R[min(-i,n)];return (2*a[0]-b[0],2*a[1]-b[1])
        if i>n: a,b=R[n],R[max(2*n-i,0)];return (2*a[0]-b[0],2*a[1]-b[1])
        return R[i]
    return [tuple(sum(w*P(i+k-m)[c] for k,w in enumerate(g))/G for c in (0,1)) for i in range(n+1)]
