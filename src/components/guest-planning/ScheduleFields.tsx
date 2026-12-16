'use client';

import { ceremonyKinds, ceremonyLabels, type WeddingSchedule } from '@/lib/guest-planning/model';

export default function ScheduleFields({
  value,
  onChange,
  disabled = false,
}: {
  value: WeddingSchedule;
  onChange: (value: WeddingSchedule) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-3">
      <legend className="mb-3 text-sm text-gray-300">
        Plusieurs choix possibles. Chaque cérémonie peut avoir sa propre date.
      </legend>
      {ceremonyKinds.map((kind) => {
        const item = value.find((entry) => entry.ceremony === kind);
        return (
          <div key={kind} className="rounded-2xl border border-gray-700 bg-gray-900 p-4">
            <label className="flex min-h-11 items-center gap-3 font-semibold">
              <input
                type="checkbox"
                checked={Boolean(item)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...value, { ceremony: kind, date: null }]
                      : value.filter((entry) => entry.ceremony !== kind),
                  )
                }
                className="size-5 accent-violet-500"
              />
              {ceremonyLabels[kind]}
            </label>
            {item && (
              <div className="mt-2 space-y-2">
                <label className="block text-sm text-gray-300">
                  Date du {ceremonyLabels[kind].toLowerCase()}
                  <input
                    type="date"
                    value={item.date ?? ''}
                    onChange={(event) =>
                      onChange(
                        value.map((entry) =>
                          entry.ceremony === kind ? { ...entry, date: event.target.value || null } : entry,
                        ),
                      )
                    }
                    className="mt-2 min-h-12 w-full min-w-0 rounded-xl border border-gray-600 bg-gray-950 px-3 text-base text-white [color-scheme:dark]"
                  />
                </label>
                <label className="flex min-h-10 items-center gap-2 text-sm text-gray-300">
                  <input
                    type="checkbox"
                    checked={item.date === null}
                    onChange={(event) => {
                      if (event.target.checked)
                        onChange(
                          value.map((entry) => (entry.ceremony === kind ? { ...entry, date: null } : entry)),
                        );
                    }}
                  />
                  Date pas encore fixée
                </label>
              </div>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
