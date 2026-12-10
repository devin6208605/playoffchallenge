"use client";
import { useState } from "react";
import type { PlayerView } from "@/lib/services/players";
import { PlayerDetailModal } from "./lineup/player-detail";
import { PlayerPicker } from "./lineup/player-picker";

export function PlayerBrowser({ players, seasonId }: { players: PlayerView[]; seasonId: number }) {
  const [detail, setDetail] = useState<PlayerView | null>(null);
  return (
    <>
      <PlayerPicker players={players} onDetails={setDetail} />
      <PlayerDetailModal player={detail} seasonId={seasonId} onClose={() => setDetail(null)} />
    </>
  );
}
