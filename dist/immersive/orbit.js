import {MathUtils,Plane,Vector3} from '../vendor/three.module.min.js'
import {captureDepth,captureScale} from '../captured.js'

const {clamp,degToRad,radToDeg}=MathUtils
export const homeAngle=degToRad(49)
export const homeYaw=white=>(white?Math.PI:0)+degToRad(9)
export const elevation=a=>clamp(a,degToRad(13),degToRad(86))

// The eye stays within the nave. The side columns start much closer to
// the board than the end walls. At the edges the ribs also lower the ceiling.
function distance(yaw,angle,x,z,lift){
  const c=Math.cos(angle),s=Math.sin(angle)
  const dx=-Math.sin(yaw)*c,dz=-Math.cos(yaw)*c
  const side=Math.abs(dx)<1e-6?Infinity:(6.18-Math.sign(dx)*x)/Math.abs(dx)
  const end=Math.abs(dz)<1e-6?Infinity:(10.75-Math.sign(dz)*z)/Math.abs(dz)
  const roof=(10.85-.54*Math.abs(x)-lift)/(s+.54*Math.abs(dx))
  return Math.min(11.25,side,end,roof)
}

// Frame the marble rim and the highest crowns in screen space. The focal
// length is derived from the unzoomed pose, so moving towards a piece never
// auto-fits the board again.
export function orbitPose({yaw,angle,zoom,x,z},width,height,region,right=0,left=0){
  const a=elevation(angle),s=Math.sin(a),c=Math.cos(a)
  const sin=Math.sin(yaw),cos=Math.cos(yaw)
  const base=distance(yaw,a,0,0,.32)
  let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity
  function include(px,py,pz){
    const forward=sin*px+cos*pz
    const depth=base+c*forward-s*(py-.32)
    const u=(-cos*px+sin*pz)/depth,v=(s*forward+c*(py-.32))/depth
    l=Math.min(l,u);r=Math.max(r,u)
    b=Math.min(b,v);t=Math.max(t,v)
  }
  for(const i of [-1,1])for(const j of [-1,1]){
    include(4.36*i,0,4.36*j)
    include(3.8*i,1.56,3.8*j)
  }
  for(const edge of [right,left])if(edge){
    // When orbiting low on the occupied side, the outside row can cross
    // the eye plane. Ease out its framing before it can dominate the board.
    const top=1.56*captureScale
    const near=base+c*(sin*edge-Math.abs(cos)*captureDepth)-s*(top-.32)
    const weight=MathUtils.smoothstep(near/base,.15,.33)
    if(weight>0)for(const z of [-captureDepth,captureDepth]){
      include(MathUtils.lerp(Math.sign(edge)*4.36,edge,weight),-.13*weight,z)
      include(MathUtils.lerp(Math.sign(edge)*3.8,edge,weight),top,z)
    }
  }
  const framing=.965*Math.min(region.w/(r-l),region.h/(t-b))
  const close=clamp((zoom-1)/1.8,0,1)
  const lift=.32+.32*close
  const d=Math.min(distance(yaw,a,x,z,lift),base/Math.max(1,zoom)**.73)
  const focal=framing*zoom*d/base
  return {
    x:x-sin*c*d,y:Math.max(1.86,lift+s*d),z:z-cos*c*d,
    // A very low angle across the short side of the hall can otherwise
    // stretch nearby pieces across most of the picture.
    yaw,pitch:-a,fov:clamp(radToDeg(2*Math.atan(height/(2*focal))),7,
      Math.min(128,Math.max(82,2*radToDeg(Math.atan(height/width)))+Math.max(0,1-zoom)*72)),
    shiftX:width/2-region.x+(r+l)*framing*.5*(1-close),
    shiftY:height/2-region.y-(t+b)*framing*.5*(1-close)
  }
}

export function projectOrbit(cam,pose,width,height){
  cam.fov=pose.fov
  cam.setViewOffset(width,height,pose.shiftX,pose.shiftY,width,height)
}

// Keep the contact point under the cursor. Projecting the top of a tall
// piece straight onto the floor can put it several ranks behind the hand.
export function gripPlane(ray,hit){
  const level=clamp(hit?.y??0,0,Math.max(0,ray.origin.y-.12))
  const plane=new Plane(new Vector3(0,1,0),-level)
  const origin=ray.intersectPlane(plane,ray.origin.clone())
  return {plane,origin}
}

export function slide(ray,grip,start){
  const point=ray.intersectPlane(grip.plane,ray.origin.clone())
  if(!point||!grip.origin)return start.clone()
  return point.sub(grip.origin).add(start)
}

// Walk, strafe or fly. For low views keep a little clearance from the
// carvings even if a move has just placed a piece at the current eye.
export function walkEye(eye,parts,forward,strafe,up){
  const s=Math.sin(eye.yaw),c=Math.cos(eye.yaw)
  let x=clamp(eye.x+s*forward+c*strafe,-5.95,5.95),z=eye.z+c*forward-s*strafe
  eye.y=clamp(eye.y+up,.46,7.2)
  if(eye.y<1.92){
    for(const part of parts){
      const scale=part.scale?.x??1
      if(eye.y>part.position.y+part.userData.height*scale+.16)continue
      const dx=x-part.position.x,dz=z-part.position.z,r=Math.hypot(dx,dz)
      const radius=.44*scale
      if(r<radius){
        x=part.position.x+radius*(r>1e-5?dx/r:-s)
        z=part.position.z+radius*(r>1e-5?dz/r:-c)
        // The outer row sits closer to the aisle limit than its radius.
        // Clamping x alone would push the eye inside the carving.
        if(Math.abs(x)>5.95){
          x=Math.sign(x)*5.95
          const gap=x-part.position.x
          if(Math.abs(gap)<radius)z=part.position.z+(dz<0?-1:1)*Math.sqrt(radius**2-gap**2)
        }
      }
    }
  }
  eye.x=clamp(x,-5.95,5.95)
  eye.z=clamp(z,-10.1,10.1)
}

// The piece barely leaves the marble while sliding. Only lift it higher
// when passing another piece. The contact shadow belongs to the board.
export function clearance(parts,held,x,z,minimum=.055){
  let y=minimum
  for(const other of parts){
    if(other===held||!other.visible)continue
    const d=Math.hypot(x-other.position.x,z-other.position.z)
    y=Math.max(y,(other.userData.height+.06)*clamp((1.06-d)/.45,0,1))
  }
  return y
}
