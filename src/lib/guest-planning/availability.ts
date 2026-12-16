/** Missing relation/function is actionable setup failure, not an empty saved list. */
export function planningSetupMissing(error: { code?: string } | null): boolean {
  return Boolean(error && ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(error.code || ''));
}
export const planningSetupMessage =
  'La sauvegarde des listes n’est pas activée sur cet environnement. Les migrations de planification doivent être appliquées par l’équipe.';
