/** The list with one item moved to another place. A place outside the list is its nearest end. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const place = Math.min(Math.max(to, 0), list.length - 1)
  const moved = list.toSpliced(from, 1)
  return moved.toSpliced(place, 0, list[from])
}
