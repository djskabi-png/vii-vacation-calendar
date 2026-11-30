type Album = { id?: string; title: string; images: string[] };

export function hourlyPlaceGallery(place?: {
  images?: string[];
  galleryGroups?: Album[];
  rooms?: { galleryGroups?: Album[] }[];
}) {
  const unitAlbumIds = new Set(place?.rooms?.flatMap(room => room.galleryGroups?.map(album => album.id).filter(Boolean) ?? []) ?? []);
  const albums = (place?.galleryGroups ?? []).filter(album => album.images.length && !(album.id && unitAlbumIds.has(album.id)));
  const isGeneral = ({ title }: Album) => /^(?:כללי(?:ת)?|גלרי(?:ה|ית) כללי(?:ת)?|general(?: gallery)?)$/iu.test(title.trim());
  const general = albums.find(isGeneral);
  const galleryGroups = general ? [general, ...albums.filter(album => album !== general)] : albums;

  // Grouped data defines the album owners. The flat feed is for older records
  // that never provided individual albums.
  const images = [...new Set((place?.galleryGroups?.length ? galleryGroups.flatMap(album => album.images) : place?.images || []).filter(Boolean))];
  return { images, galleryGroups };
}
