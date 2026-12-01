const publishedRoomOrders: Readonly<Record<string, readonly number[]>> = {
  // The supplier detail sequence differs from the published room order.
  // Source: https://www.vii.co.il/villa_esem_harimon
  "vacation-296": [1486, 1487, 716, 2072],
};

export function orderedVacationSupplierRooms<T extends { id?: number }>(slug: string, rooms: T[]): T[] {
  const publishedOrder = publishedRoomOrders[slug];
  if (!publishedOrder) return rooms;

  const positions = new Map(publishedOrder.map((id, index) => [id, index]));
  const position = (room: T) => positions.get(room.id ?? 0) ?? publishedOrder.length;
  return [...rooms].sort((first, second) => position(first) - position(second));
}
