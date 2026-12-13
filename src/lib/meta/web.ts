const commercialPaths = new Set(['/', '/pricing', '/exemples', '/demande', '/demo']);

export function isMetaCommercialPath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return commercialPaths.has(path);
}
