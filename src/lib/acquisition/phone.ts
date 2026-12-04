export function normalizeAcquisitionPhone(value: string): string | null {
  const compact = value.trim().replace(/[\s().-]/g, '');
  const digits = compact.replace(/\D/g, '');

  if (/^\+243[89]\d{8}$/.test(compact)) return compact;
  if (/^243[89]\d{8}$/.test(digits)) return `+${digits}`;
  if (/^0[89]\d{8}$/.test(digits)) return `+243${digits.slice(1)}`;
  if (/^[89]\d{8}$/.test(digits)) return `+243${digits}`;
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  return null;
}

export function displayAcquisitionPhone(value: string): string {
  const normalized = normalizeAcquisitionPhone(value);
  return normalized || value;
}
