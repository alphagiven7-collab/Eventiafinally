import { getInvitationAppTheme } from '@/lib/pwa/invitation-app';
import { invitationManifest } from '@/lib/pwa/invitation-manifest';

export const revalidate = 60;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const theme = await getInvitationAppTheme(slug);
  return Response.json(invitationManifest(slug, theme), {
    headers: { 'Content-Type': 'application/manifest+json; charset=utf-8' },
  });
}
