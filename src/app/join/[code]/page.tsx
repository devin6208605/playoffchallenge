import { redirect } from "next/navigation";
import { CreateEntry } from "@/components/create-entry";
import { ActionForm } from "@/components/form";
import { joinLeagueAction } from "@/app/actions/leagues";
import { currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { getLeagueByCode, isLeagueMember } from "@/lib/services/leagues";
import { getEntryForUser } from "@/lib/services/lineup";
import { getSeason } from "@/lib/services/season";

export const dynamic = "force-dynamic";

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const db = getDb();
  const league = await getLeagueByCode(db, code);
  if (!league) return <div className="panel mx-auto max-w-md p-6 text-center"><h1 className="text-2xl font-extrabold">Invite not found</h1><p className="text-sm text-muted">Check the link or ask the commissioner for a new one.</p></div>;
  const user = await currentUser();
  if (!user) redirect(`/signup?next=${encodeURIComponent(`/join/${league.invite_code}`)}`);
  if (await isLeagueMember(db, league.id, user.id)) redirect(`/leagues/${league.id}`);
  const season = (await getSeason(db, league.season_id))!;
  const entry = await getEntryForUser(db, user.id, season.id);
  return (
    <div className="mx-auto max-w-md space-y-4">
      <div className="panel p-5 text-center">
        <div className="label">You&apos;re invited to</div>
        <h1 className="text-3xl font-extrabold">{league.name}</h1>
        <p className="text-sm text-muted">{season.name}</p>
        {league.description && <p className="mt-2 text-sm">{league.description}</p>}
      </div>
      {entry ? (
        <div className="panel p-5">
          <ActionForm action={joinLeagueAction} submit={`Join with "${entry.name}"`}>
            <input type="hidden" name="code" value={league.invite_code} />
          </ActionForm>
        </div>
      ) : (
        <CreateEntry seasonId={season.id} seasonName={season.name} defaultName={`${user.display_name}'s Picks`} next={`/join/${league.invite_code}`} />
      )}
    </div>
  );
}
