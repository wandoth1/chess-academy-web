import * as T from '../vendor/three.module.min.js'

// Independent flat faces for the chamfers. Each finish is submitted as one
// mesh, including all the lettering and all the inlays on the four rails.
class Cut {
  positions=[]
  uv=[]
  face(a,b,c,d) {
    for(const point of d?[a,b,c,a,c,d]:[a,b,c]) {
      const [x,y,z,u=x*.71+y*.25,v=z*.71-y*.51]=point
      this.positions.push(x,y,z)
      this.uv.push(u,v)
    }
  }
  geometry() {
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
    g.computeVertexNormals()
    return g
  }
}

const corners=[[1,-1],[-1,-1],[-1,1],[1,1]]
function rim(cut,profile,point=(x,y,z)=>[x,y,z],lid=false) {
  let prev
  for(const [r,y] of profile) {
    const row=corners.map(([x,z])=>point(r*x,y,r*z))
    if(prev) {
      for(let i=0;i<4;i++) {
        const n=(i+1)%4
        cut.face(row[i],row[n],prev[n],prev[i])
      }
    } else if(lid) cut.face(...row)
    prev=row
  }
}

function slabs(light,dark) {
  for(let rank=0;rank<8;rank++) for(let file=0;file<8;file++) {
    const index=rank*8+file
    const angle=index*2.39996
    const cs=.61*Math.cos(angle),sn=.61*Math.sin(angle)
    const u=index*.357%1,v=index*.783%1
    rim((rank+file)%2?light:dark,[[.487,0],[.497,-.009],[.497,-.032]],
      (x,y,z)=>[file-3.5+x,y,3.5-rank+z,u+x*cs-z*sn,v+z*cs+x*sn],true)
  }
}

// Hand-cut Roman capitals and numerals in a 6 x 10 grid. The position and
// orientation are fixed to Black's view, including the two rank rails.
const runes={
  A:['00 3a 60','14 54','00 20','40 60'],
  B:['00 10 1a 0a','1a 4a 69 67 45 15','45 64 62 50 10'],
  C:['69 4a 2a 08 02 20 40 61','6a 67'],
  D:['00 10 1a 0a','1a 4a 68 62 40 10'],
  E:['62 60 00 0a 6a 68','05 45','46 44'],
  F:['00 10 1a 6a 68','20 10','15 45','46 44'],
  G:['67 69 4a 2a 08 02 20 50 62 64 44'],
  H:['0a 2a','1a 10','00 20','4a 6a','5a 50','40 60','15 55'],
  1:['18 3a 30','10 50'],
  2:['08 1a 4a 69 67 54 00 60 62'],
  3:['09 1a 4a 69 67 45 25','45 64 62 50 10 01'],
  4:['50 5a 03 63','40 60'],
  5:['6a 1a 16 56 64 62 50 10 01'],
  6:['59 3a 18 04 02 10 50 62 64 45 15 04'],
  7:['08 0a 6a 20'],
  8:['25 07 09 1a 4a 69 67 45 25 04 02 10 50 62 64 45']
}

function letter(cut,char,x,z,white=false) {
  const scale=white?-.016:.016
  for(const path of runes[char]) {
    let a,b
    for(const point of path.split(' ')) {
      const c=x-(parseInt(point[0],16)-3)*scale
      const d=z+(parseInt(point[1],16)-5)*scale
      if(a!==undefined) {
        const k=.009/Math.hypot(c-a,d-b),u=(c-a)*k,v=(d-b)*k
        cut.face([a-u+v,.008,b-v-u],[a-u-v,.008,b-v+u],
          [c+u-v,.008,d+v+u],[c+u+v,.008,d+v-u])
      }
      a=c; b=d
    }
  }
}

function lozenge(cut,x,z,rx,rz,h) {
  const edge=[[x+rx,.005,z],[x,.005,z-rz],[x-rx,.005,z],[x,.005,z+rz]]
  for(let i=0;i<4;i++) cut.face(edge[i],edge[(i+1)%4],[x,h,z])
}

function engraving({bronze,gold,edge,rune,reverse}) {
  rim(bronze,[[3.998,-.03],[4.006,.002],[4.019,.011],[4.036,.011],[4.05,.004]])
  rim(edge,[[4.05,.004],[4.292,.004],[4.31,-.02]])
  rim(bronze,[[4.288,.004],[4.307,.017],[4.328,.017],[4.35,-.007],
    [4.35,-.041],[4.322,-.059]])
  rim(edge,[[4.322,-.059],[4.322,-.089],[4.34,-.098],[4.34,-.129]])
  for(const r of [4.023,4.064,4.266,4.31]) {
    const y=r<4.05?.011:r>4.29?.017:.004
    rim(gold,[[r,y],[r+.006,y+.005],[r+.012,y]])
  }
  for(const sign of [-1,1]) {
    const pos=sign*4.171
    for(let i=0;i<8;i++) {
      letter(rune,'ABCDEFGH'[i],i-3.5,pos)
      letter(rune,String(i+1),pos,3.5-i)
      letter(reverse,'ABCDEFGH'[i],i-3.5,pos,true)
      letter(reverse,String(i+1),pos,3.5-i,true)
    }
    // Chased spearheads and small raised bosses between the labels.
    for(let i=-3;i<=3;i++) {
      lozenge(gold,i,pos,.073,.064,.039)
      lozenge(gold,pos,i,.064,.073,.039)
      for(const side of [-1,1]) {
        const t=i+side*.208
        lozenge(bronze,t,pos,.134,.021,.022)
        lozenge(bronze,pos,t,.021,.134,.022)
      }
    }
    for(const dir of [-1,1]) {
      const end=dir*4.171
      lozenge(gold,pos,end,.095,.095,.069)
      lozenge(bronze,pos,dir*3.926,.032,.148,.029)
      lozenge(bronze,dir*3.926,pos,.148,.032,.029)
    }
  }
}

export function makeBoard(materials,own) {
  const group=new T.Group()
  group.name='Court · marble and bronze'
  function add(name,geometry,y=0,receive=true) {
    const mesh=new T.Mesh(own(geometry),materials[name])
    mesh.name=name
    mesh.position.y=y
    mesh.receiveShadow=receive
    group.add(mesh)
    return mesh
  }
  const cuts={light:new Cut(),dark:new Cut(),edge:new Cut(),gold:new Cut(),bronze:new Cut(),rune:new Cut()}
  slabs(cuts.light,cuts.dark)
  const reverse=new Cut()
  engraving({...cuts,reverse})
  for(const [name,cut] of Object.entries(cuts)) add(name,cut.geometry())
  const normal=group.getObjectByName('rune')
  const flipped=own(reverse.geometry())
  const original=normal.geometry
  group.userData.orient=white=>{normal.geometry=white?flipped:original}
  add('edge',new T.BoxGeometry(8.642,.104,8.642),-.077)
  add('ground',new T.PlaneGeometry(9.78,9.78).rotateX(-Math.PI/2),-.128,false).renderOrder=-3
  return group
}
