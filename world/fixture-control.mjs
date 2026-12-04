// The contact patch belongs to the moving control. Its world position follows
// the rendered hardware in both directions, including the travel of a lever.
export function fixtureControl(node, point, type, pose, initial=0) {
  node.userData.dynamic=true;
  const local=node.position.clone().fromArray(point), world=local.clone();
  pose(initial);
  return { type, pose, orientation:out=>node.getWorldQuaternion(out), point:()=>node.localToWorld(world.copy(local)) };
}
