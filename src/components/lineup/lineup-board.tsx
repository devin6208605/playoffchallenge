"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ConfirmDialog, Modal } from "@/components/modal";
import type { PlayerView, SlotView } from "@/lib/services/players";
import type { Slot } from "@/lib/scoring/types";
import { PlayerCard, POSITION_LABEL } from "./player-card";
import { PlayerDetailModal } from "./player-detail";
import { PlayerPicker } from "./player-picker";

export const BYE_MESSAGE =
  "Players on a bye week will earn zero fantasy points this round but will retain their eligibility for bonus multipliers in future rounds.";

interface Props {
  seasonId: number;
  roundNumber: number;
  editable: boolean;
  slots: SlotView[];
  pool: PlayerView[];
  prevStreaks: Record<number, number>;
  maxMultiplier: number;
  configId: number;
}

type Pending = { slot: Slot; player: PlayerView | null; confirm?: boolean };

export function LineupBoard({ seasonId, roundNumber, editable, slots, pool, prevStreaks, maxMultiplier, configId }: Props) {
  const router = useRouter();
  const [pickerSlot, setPickerSlot] = useState<Slot | null>(null);
  const [detail, setDetail] = useState<{ player: PlayerView; slot?: SlotView } | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; message: string; label: string; danger?: boolean; then: () => void } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();

  const takenIds = slots.map((s) => s.player?.id).filter((x): x is number => x != null);

  async function save(p: Pending) {
    setError(null);
    setBusyId(p.player?.id ?? -1);
    try {
      const res = await fetch("/api/lineup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ seasonId, slot: p.slot, playerId: p.player?.id ?? null, confirm: p.confirm ?? false }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 && body.code === "confirm_required") {
        setConfirm({ title: "Lose multiplier?", message: body.error, label: "Replace anyway", danger: true, then: () => save({ ...p, confirm: true }) });
        return;
      }
      if (!res.ok) {
        setError(body.error ?? "Could not save your lineup.");
        return;
      }
      setPickerSlot(null);
      startTransition(() => router.refresh());
    } catch {
      setError("Network error — your lineup was not changed.");
    } finally {
      setBusyId(null);
    }
  }

  function multiplierWarning(slot: SlotView, then: () => void) {
    if (slot.multiplier != null && slot.multiplier > 1) {
      setConfirm({
        title: "Lose multiplier?",
        message: `Replacing this player will cause you to lose their existing ${slot.multiplier}x multiplier. Your replacement player will begin at 1x. Are you sure you want to continue?`,
        label: "Continue",
        danger: true,
        then,
      });
    } else then();
  }

  function pick(player: PlayerView) {
    const slot = slots.find((s) => s.slot === pickerSlot)!;
    const go = () => save({ slot: slot.slot, player, confirm: true });
    const afterBye = () => (player.availability === "bye"
      ? setConfirm({ title: "Player on bye", message: BYE_MESSAGE, label: `Add ${player.name}`, then: go })
      : go());
    // Moving a player already in the lineup between RB1/RB2 or WR1/WR2 keeps the streak, no warning needed.
    if (takenIds.includes(player.id)) return go();
    multiplierWarning(slot, afterBye);
  }

  const pickerView = slots.find((s) => s.slot === pickerSlot);
  const pickerPos = pickerSlot ? POSITION_LABEL[pickerSlot] : undefined;

  return (
    <>
      {error && (
        <div role="alert" className="mb-3 flex items-start justify-between gap-3 rounded-[3px] border border-bad/50 bg-bad/10 px-3 py-2 text-sm text-bad">
          <span>{error}</span>
          <button onClick={() => setError(null)} aria-label="Dismiss">×</button>
        </div>
      )}
      <div className={`grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8 ${isPending ? "opacity-70 transition-opacity" : ""}`}>
        {slots.map((s) => (
          <PlayerCard
            key={s.slot}
            view={s}
            editable={editable}
            onAdd={() => setPickerSlot(s.slot)}
            onReplace={() => setPickerSlot(s.slot)}
            onRemove={() => multiplierWarning(s, () =>
              setConfirm({ title: "Remove player?", message: `Remove ${s.player?.name} from your ${POSITION_LABEL[s.slot]} spot? An empty spot scores 0.`, label: "Remove", danger: true, then: () => save({ slot: s.slot, player: null, confirm: true }) }),
            )}
            onDetails={(p) => setDetail({ player: p, slot: s })}
          />
        ))}
      </div>

      <Modal open={!!pickerSlot} onClose={() => setPickerSlot(null)} title={`${pickerView?.player ? "Replace" : "Add"} ${pickerPos ?? ""}`} wide>
        {pickerSlot && (
          <>
            {pickerView?.player && pickerView.multiplier != null && pickerView.multiplier > 1 && (
              <p className="border-b border-line bg-orange/10 px-3 py-2 text-sm text-orange">
                {pickerView.player.name} currently carries a {pickerView.multiplier}x multiplier. A replacement starts at 1x.
              </p>
            )}
            <PlayerPicker
              players={pool.filter((p) => p.position === pickerPos)}
              position={pickerPos}
              takenIds={takenIds}
              prevStreaks={prevStreaks}
              maxMultiplier={maxMultiplier}
              busyId={busyId}
              onPick={pick}
              onDetails={(p) => setDetail({ player: p })}
            />
          </>
        )}
      </Modal>

      <PlayerDetailModal
        player={detail?.player ?? null}
        seasonId={seasonId}
        configId={configId}
        selection={detail?.slot ? { multiplier: detail.slot.multiplier, base: detail.slot.base, adjusted: detail.slot.adjusted, roundNumber } : null}
        onClose={() => setDetail(null)}
      />

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title ?? ""}
        message={confirm?.message ?? ""}
        confirmLabel={confirm?.label}
        danger={confirm?.danger}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const then = confirm?.then;
          setConfirm(null);
          then?.();
        }}
      />
    </>
  );
}
