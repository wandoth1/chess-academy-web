// Start near the middle of the right-hand edge. Fill outwards so the pieces
// already standing beside the board stay put as the game continues.
export const captureScale=.78
const firstFile=4.94, spacing=.75
export const captureDepth=spacing*4
export function besideBoard(index,white=true) {
  const side=white?1:-1
  const outer=index>=8
  const x=firstFile+(outer?spacing:0)
  // Stagger the second column so its silhouettes show through the gaps.
  const row=outer?Math.ceil((index-8)/2):Math.floor(index/2)+.5
  const z=row*spacing*(index%2?-1:1)
  return [x*side,z*side]
}

// Use the same envelope for a whole column, independent of piece height.
export function outsideEdge(count) {
  return count?firstFile+(count>8?spacing:0)+spacing/2:0
}
