import { useState } from "react";
import type { TeamMemberInfo } from "../../../entities/game/index.js";
import type { RunAction } from "../../../shared/lib/index.js";
import { Button, ConfirmButton } from "../../../shared/ui/index.js";
import { adjustTrack, removeMember, setCaptain } from "../api/manage-team-api.js";

interface TeamAdminActionsProps {
  teamId: string;
  members: TeamMemberInfo[];
  run: RunAction;
}

export function TeamAdminActions({ teamId, members, run }: TeamAdminActionsProps) {
  const [manualUserId, setManualUserId] = useState("");

  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-1.5">
        <Button variant="accent" onClick={() => run(() => adjustTrack(teamId, 1, "Корректировка ведущего"))}>
          +1 клетка
        </Button>
        <Button variant="ghost" onClick={() => run(() => adjustTrack(teamId, -1, "Корректировка ведущего"))}>
          −1 клетка
        </Button>
      </div>

      {members.length === 0 ? (
        <p className="text-xs text-mu">В команде пока никого. Передайте код капитану.</p>
      ) : (
        <ul className="divide-y divide-ln rounded-lg border border-ln bg-sf">
          {members.map((member) => (
            <li key={member.userId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-fg">
                  {member.displayName}
                  {member.username ? <span className="text-mu"> @{member.username}</span> : null}
                </span>
                <span className="font-mono text-[11px] text-mu">Telegram ID: {member.userId}</span>
              </div>
              {member.role === "captain" ? (
                <span className="shrink-0 rounded-md bg-ac/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-ac">
                  капитан
                </span>
              ) : (
                <div className="flex shrink-0 gap-1.5">
                  <Button variant="ghost" onClick={() => run(() => setCaptain(teamId, member.userId))}>
                    Назначить капитаном
                  </Button>
                  <ConfirmButton
                    confirmLabel="Удалить?"
                    onConfirm={() => run(() => removeMember(member.userId))}
                  >
                    ✕
                  </ConfirmButton>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <form
        className="flex flex-wrap items-end gap-2 rounded-xl border border-ln bg-sf p-3"
        onSubmit={(e) => {
          e.preventDefault();
          const parsed = Number(manualUserId.trim());
          if (!Number.isInteger(parsed) || parsed <= 0) return;
          void run(() => setCaptain(teamId, parsed)).then((ok) => {
            if (ok) setManualUserId("");
          });
        }}
      >
        <label className="grid min-w-[180px] flex-1 gap-1 text-xs font-medium text-mu">
          Назначить капитана по Telegram ID
          <input
            type="number"
            inputMode="numeric"
            min={1}
            value={manualUserId}
            onChange={(e) => setManualUserId(e.target.value)}
            placeholder="Например: 123456789"
            className="h-11 rounded-lg border border-ln bg-sf2 px-3 font-mono text-sm text-fg"
          />
        </label>
        <button
          type="submit"
          disabled={!manualUserId.trim()}
          className="h-11 rounded-xl bg-ac px-3.5 text-xs font-semibold text-acfg disabled:opacity-45"
        >
          Назначить по ID
        </button>
      </form>
    </div>
  );
}
