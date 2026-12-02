// Offline diffuse transport baker. Inputs are the fixed meshes exported by export-scene.cjs.
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <string>
#include <thread>
#include <vector>
using namespace std;

struct Vec {
  float x=0,y=0,z=0;
  Vec operator+(Vec v)const{return{x+v.x,y+v.y,z+v.z};}
  Vec operator-(Vec v)const{return{x-v.x,y-v.y,z-v.z};}
  Vec operator*(float k)const{return{x*k,y*k,z*k};}
  float dot(Vec b)const{return x*b.x+y*b.y+z*b.z;}
  Vec cross(Vec b)const{return{y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x};}
  Vec unit()const{return *this*(1.f/sqrtf(dot(*this)));}
  float at(int axis)const{return axis==0?x:axis==1?y:z;}
};
struct Tri {Vec p,edge1,edge2,normal,center,tint;};
struct Node {Vec lo,hi;int begin,end,left=-1,right=-1;};
struct Hit {int index=-1;float distance=100;};
struct Chart {char axis;int sign;float plane,u0,u1,v0,v1;int x,y,w,h;};
vector<Tri> triangles; vector<Node> nodes;
Vec minVec(Vec a,Vec b){return{min(a.x,b.x),min(a.y,b.y),min(a.z,b.z)};}
Vec maxVec(Vec a,Vec b){return{max(a.x,b.x),max(a.y,b.y),max(a.z,b.z)};}

int buildTree(int start,int end) {
  Vec lo{1e5,1e5,1e5},hi=lo*-1;
  for(int i=start;i<end;i++){
    const Tri&t=triangles[i];
    for(Vec p:{t.p,t.p+t.edge1,t.p+t.edge2}){lo=minVec(lo,p);hi=maxVec(hi,p);}
  }
  int id=nodes.size();nodes.push_back({lo,hi,start,end});
  if(end-start>8) {
    Vec extent=hi-lo;
    int axis=extent.x>extent.y?(extent.x>extent.z?0:2):(extent.y>extent.z?1:2);
    int mid=(start+end)/2;
    nth_element(triangles.begin()+start,triangles.begin()+mid,triangles.begin()+end,
      [axis](const Tri&a,const Tri&b){return a.center.at(axis)<b.center.at(axis);});
    const int left=buildTree(start,mid),right=buildTree(mid,end);
    nodes[id].left=left;nodes[id].right=right;
  }
  return id;
}

bool trace(Vec start,Vec dir,Hit& nearest,bool any=false) {
  Vec inv{1/dir.x,1/dir.y,1/dir.z};
  int stack[96]={0},count=1;
  while(count){
    const Node&node=nodes[stack[--count]];
    float low=.001f,high=nearest.distance;
    for(int i=0;i<3;i++){
      float a=(node.lo.at(i)-start.at(i))*inv.at(i),b=(node.hi.at(i)-start.at(i))*inv.at(i);
      low=max(low,min(a,b));high=min(high,max(a,b));
    }
    if(high<low)continue;
    if(node.left>=0){stack[count++]=node.left;stack[count++]=node.right;continue;}
    for(int i=node.begin;i<node.end;i++){
      const Tri&t=triangles[i];Vec v=dir.cross(t.edge2);float det=t.edge1.dot(v);
      if(abs(det)<1e-9f)continue;
      Vec p=start-t.p;float u=p.dot(v)/det;
      if(u<0||u>1)continue;
      Vec q=p.cross(t.edge1);float w=dir.dot(q)/det;
      if(w<0||u+w>1)continue;
      const float distance=t.edge2.dot(q)/det;
      if(distance<.001f||distance>=nearest.distance)continue;
      nearest={i,distance};if(any)return true;
    }
  }
  return nearest.index>=0;
}

struct Opening {Vec center,normal,horizontal;float width,height;};
const Opening windows[]={
  {{-.025,1.785,2.45},{1,0,0},{0,0,1},2.65,1.75},
  {{9.225,1.805,2.6},{-1,0,0},{0,0,1},1.71,1.62},
  {{2,1.90,10.025},{0,0,-1},{1,0,0},1.55,1.45},
  {{9.225,2.265,5.55},{-1,0,0},{0,0,1},1.17,.78}
};
float aperture(Vec point,Vec normal,float u,float v) {
  float total=0;
  for(const auto&w:windows){
    Vec target=w.center+w.horizontal*((u-.5f)*w.width)+Vec{0,(v-.5f)*w.height,0};
    Vec delta=target-point;const float distance2=delta.dot(delta),distance=sqrtf(distance2);
    Vec dir=delta*(1/distance);
    const float area=w.width*w.height;
    float form=max(0.f,normal.dot(dir))*max(0.f,-w.normal.dot(dir))*area/(distance2+area*.34f);
    if(form<.002f)continue;
    Hit test;test.distance=distance-.001f;
    if(!trace(point,dir,test,true))total+=form;
  }
  return total;
}

float fraction(float v){return v-floorf(v);}
uint32_t hash32(uint32_t v){v^=v>>16;v*=0x7feb352d;v^=v>>15;v*=0x846ca68b;return v^(v>>16);}
float hash01(uint32_t v){return(hash32(v)>>8)/16777216.f;}
struct Lighting {float occlusion;Vec bounce;};
Lighting integrate(Vec origin,Vec n,uint32_t seed) {
  auto tangent=n.cross(abs(n.y)<.8f?Vec{0,1,0}:Vec{1,0,0}).unit();
  auto bitangent=n.cross(tangent);
  float oa=0,direct=0;Vec bounce;
  constexpr int samples=32;
  const float r=hash01(seed),s=hash01(seed+26547),r2=hash01(seed+3341);
  for(int i=0;i<samples;i++) {
    const float radial=sqrtf((i+.5f)/samples),angle=6.2831853f*fraction(i*.61803399f+r);
    Vec dir=tangent*(radial*cosf(angle))+bitangent*(radial*sinf(angle))+n*sqrtf(1-radial*radial);
    Hit h;
    if(trace(origin,dir,h)) {
      // A nearby obstruction blocks considerably more diffuse illumination than a distant wall.
      oa+=expf(-h.distance/.49f);
      const Tri&t=triangles[h.index];
      Vec face=t.normal.dot(dir)>0?t.normal*-1:t.normal;
      const Vec hitPoint=origin+dir*h.distance+face*.009f;
      const float illumination=aperture(hitPoint,face,fraction(i*.7548777f+s),fraction(i*.5698403f+r2));
      bounce=bounce+t.tint*illumination;
    }
    if(i<16)direct+=aperture(origin,n,fraction(i*.7548777f+r2),fraction(i*.5698403f+s));
  }
  const float openness=1-oa/samples;
  direct/=16;bounce=bounce*(1.f/samples);
  const float ambient=clamp(.16f+.71f*openness+.15f*sqrtf(min(1.0f,direct)),.19f,1.0f);
  // Colour from the first diffuse hit gives warm timber/tile bounce. Addition is kept
  // small as the live renderer already evaluates direct lighting and the probe.
  Vec rgb={.10f+.46f*direct+1.8f*bounce.x,.083f+.44f*direct+1.76f*bounce.y,.065f+.41f*direct+1.7f*bounce.z};
  return {ambient,rgb*openness};
}

int main(int argc,char**argv) {
  if(argc!=2)return 1;
  string dir=argv[1];ifstream input(dir+"/triangles.bin",ios::binary);
  array<float,12> rec;
  while(input.read((char*)rec.data(),sizeof(rec))){
    Vec p{rec[0],rec[1],rec[2]},q{rec[3],rec[4],rec[5]},r{rec[6],rec[7],rec[8]};
    Vec a=q-p,b=r-p,normal=a.cross(b);if(normal.dot(normal)<1e-15f)continue;
    triangles.push_back({p,a,b,normal.unit(),(p+q+r)*(1.f/3),{rec[9],rec[10],rec[11]}});
  }
  if(triangles.empty())return 2;
  buildTree(0,triangles.size());
  ifstream layout(dir+"/charts.txt");Chart c;vector<Chart> charts;
  while(layout>>c.axis>>c.sign>>c.plane>>c.u0>>c.u1>>c.v0>>c.v1>>c.x>>c.y>>c.w>>c.h)charts.push_back(c);
  constexpr int size=1024;
  vector<unsigned char> ao(size*size,255),rgb(size*size*3,0);
  for(const Chart&chart:charts) {
    atomic<int> next{0};vector<thread> workers;
    for(int i=0;i<4;i++)workers.emplace_back([&]{
      int row;
      while((row=next++)<chart.h)for(int col=0;col<chart.w;col++){
        const float u=chart.u0+(chart.u1-chart.u0)*col/(chart.w-1),v=chart.v0+(chart.v1-chart.v0)*row/(chart.h-1);
        Vec p,n;
        if(chart.axis=='y'){
          p={u,chart.plane,v};n.y=chart.sign;
          if(chart.sign==1&&u>=8.02f&&u<=9.10f&&v>=4.49f&&v<=6.71f)p.y=.083f;
        } else if(chart.axis=='x'){p={chart.plane,v,u};n.x=chart.sign;}
        else {p={u,v,chart.plane};n.z=chart.sign;}
        int idx=(chart.y+row)*size+chart.x+col;
        const auto result=integrate(p+n*.003f,n,idx);
        ao[idx]=lroundf(result.occlusion*255);
        for(int i=0;i<3;i++)rgb[idx*3+i]=lroundf(clamp(result.bounce.at(i),0.f,1.f)*255);
      }
    });
    for(auto&t:workers)t.join();
    for(int y=-4;y<chart.h+4;y++)for(int x=-4;x<chart.w+4;x++){
      if(y>=0&&y<chart.h&&x>=0&&x<chart.w)continue;
      int idx=(chart.y+y)*size+chart.x+x;
      int src=(chart.y+clamp(y,0,chart.h-1))*size+chart.x+clamp(x,0,chart.w-1);
      ao[idx]=ao[src];for(int k=0;k<3;k++)rgb[3*idx+k]=rgb[3*src+k];
    }
  }
  ofstream a(dir+"/occlusion.pgm",ios::binary),b(dir+"/bounce.ppm",ios::binary);
  a<<"P5\n1024 1024\n255\n";a.write((char*)ao.data(),ao.size());
  b<<"P6\n1024 1024\n255\n";b.write((char*)rgb.data(),rgb.size());
}
