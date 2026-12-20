import * as T from '../vendor/three.module.min.js'

// Painted shafts of sunlight stay in world space. They share one draw call
// across the windows. The board and the pieces occlude them normally.
export function sunbeams(scene){
  const vertices=[],uv=[],indices=[]
  for(let bay=-1;bay<=2;bay++)for(const band of [-1,0,1]){
    const i=vertices.length/3, z=bay*4.8+band*.66
    const y=band===0?6.35:5.48, x=7.91
    for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
      const cross=(u-.5)*(1.07+v*.85)
      vertices.push(x-9*v,y-(y+.18)*v+cross*.36,z-v*5.25+cross)
      uv.push(u,v)
    }
    indices.push(i,i+1,i+2,i,i+2,i+3)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(indices)
  const shafts=new T.Mesh(geo,new T.ShaderMaterial({
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:`
      varying vec2 coord;
      void main(){
        coord=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 coord;
      void main(){
        float x=coord.x,y=coord.y;
        float falloff=smoothstep(.0,.32,x)*(1.-smoothstep(.68,1.,x));
        float scatter=.92+.07*sin(62.*x)+.065*cos(33.*x);
        float mask=falloff*smoothstep(.0,.17,y)*pow(1.-y,1.35);
        gl_FragColor=vec4(1.,.727,.443,mask*scatter*.20);
      }`
  }))
  scene.add(shafts)
  // Deterministic dust, tiny and sparse. No animation loop when idle.
  let seed=94
  const random=()=>{seed=seed*16807%2147483647;return seed/2147483647}
  const xyz=[],radii=[]
  for(let i=0;i<530;i++){
    xyz.push(14*random()-7,random()*5,18*random()-7)
    radii.push(.14+random()**3)
  }
  const dustGeometry=new T.BufferGeometry()
  dustGeometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  dustGeometry.setAttribute('radius',new T.Float32BufferAttribute(radii,1))
  const time={value:0}
  const material=new T.ShaderMaterial({
    uniforms:{time},transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`
      uniform float time;
      attribute float radius;
      varying float glow;
      void main(){
        vec3 p=position;
        p.y+=.13*sin(time*.45+p.x);
        p.x+=.12*cos(time*.38+p.z);
        vec4 v=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(22.*radius/max(.02,-v.z),1.,7.);
        glow=smoothstep(.38,2.,-v.z)*radius;
      }`,
    fragmentShader:`
      varying float glow;
      void main(){
        float d=distance(gl_PointCoord,vec2(.5));
        gl_FragColor=vec4(1.,.76,.39,glow*(1.-smoothstep(.0,.5,d)));
      }`
  })
  scene.add(new T.Points(dustGeometry,material))
  return seconds=>{time.value=seconds}
}
