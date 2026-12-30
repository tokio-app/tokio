import { Alert, Profile } from "@/common/schemas";
import { CustomGift } from "@/common/types";
import { alertName } from "@/common/util";
import {
  AlertItem,
  DeleteAlertModal,
  EmoteOption,
  EmptyState,
  SettledInput,
  TestState,
  useFocusAfterDelete,
} from "@/components";
import { AlertTestRequest, Updater } from "@/hooks";
import { useT } from "@/ui/i18n";
import { RefObject, useRef, useState } from "react";
import styles from "../alerts.module.css";
import { alertGroups, groupNamed } from "../helper";

type Props = {
  items: Alert[];
  // Alerts can overlap, but for a group's
  simultaneous: boolean;
  // Shows only the alerts whose names have it
  search: string;
  // TikTok's gifts and the ones seen in LIVEs, see giftOptions
  gifts: CustomGift[];
  emotes: EmoteOption[];
  // The sound test loading or playing
  testing: TestState;
  onTest: (req: AlertTestRequest) => void;
  update: Updater<Profile["alerts"]>;
  onEdit: (id: string) => void;
  // Takes the focus when the last alert is deleted
  addRef: RefObject<HTMLButtonElement | null>;
};

/**
 * The alerts, each group's under its name, which renames it, and then the
 * ones in none: a new alert goes last, by the page's bottom add button.
 */
export function ItemsSection({
  items,
  simultaneous,
  search,
  gifts,
  emotes,
  testing,
  onTest,
  update,
  onEdit,
  addRef,
}: Props) {
  const t = useT();
  const list = useRef<HTMLDivElement>(null);
  // The alert waiting for the user to confirm it's deleted, by its place in
  // the rows shown
  const [deleting, setDeleting] = useState<{
    id: string;
    name: string;
    at: number;
  } | null>(null);
  const needle = search.trim().toLowerCase();
  // Each keeps its place in the list, which its default name counts
  const shown = items
    .map((alert, index) => ({ alert, index }))
    .filter(({ alert, index }) =>
      alertName(alert.name, index).toLowerCase().includes(needle),
    );
  const groups = alertGroups(items);
  // One plain list while there are none
  const headed = groups.length > 0;
  const blocks = [...groups, ""]
    .map((group) => ({
      group,
      rows: shown.filter(({ alert }) => alert.group === group),
    }))
    .filter(({ rows }) => rows.length > 0);
  // As the page shows them
  const order = blocks.flatMap(({ rows }) => rows.map(({ alert }) => alert.id));
  const deleted = useFocusAfterDelete(
    items.map((alert) => alert.id),
    list,
    addRef,
    "[data-alert]",
  );

  return (
    <>
      {/* On the page, as the other pages' empty lists */}
      {shown.length === 0 ? (
        <EmptyState>
          {t(items.length > 0 ? "alerts.items.notFound" : "alerts.items.empty")}
        </EmptyState>
      ) : (
        <div ref={list} className={styles.blocks}>
          {blocks.map(({ group, rows }, i) => (
            // By place: a renamed group's field keeps the focus
            <div
              key={i}
              role={headed ? "group" : undefined}
              aria-label={headed ? group || t("alerts.groups.none") : undefined}
            >
              {headed && (
                <div className={styles.block_header}>
                  {group ? (
                    <SettledInput
                      className={styles.block_name}
                      aria-label={t("alerts.groups.name")}
                      value={group}
                      onChange={(typed) => {
                        const others = groups.filter((g) => g !== group);
                        const name = groupNamed(typed, others);
                        if (!name) return;
                        update((s) => {
                          for (const alert of s.items) {
                            if (alert.group === group) alert.group = name;
                          }
                        });
                      }}
                    />
                  ) : (
                    <span className={styles.block_title}>
                      {t("alerts.groups.none")}
                    </span>
                  )}
                  {simultaneous && (
                    <span className={styles.block_hint}>
                      {t(
                        group ? "alerts.groups.turns" : "alerts.groups.overlap",
                      )}
                    </span>
                  )}
                </div>
              )}
              <div className={styles.items}>
                {rows.map(({ alert, index }) => (
                  <AlertItem
                    key={alert.id}
                    alert={alert}
                    index={index}
                    gifts={gifts}
                    emotes={emotes}
                    testing={testing}
                    onTest={onTest}
                    onChange={(changed) =>
                      update((s) => {
                        const at = s.items.findIndex(
                          (a) => a.id === changed.id,
                        );
                        if (at !== -1) s.items[at] = changed;
                      })
                    }
                    onEdit={() => onEdit(alert.id)}
                    onRemove={() =>
                      setDeleting({
                        id: alert.id,
                        name: alertName(alert.name, index),
                        at: order.indexOf(alert.id),
                      })
                    }
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {deleting && (
        <DeleteAlertModal
          item={deleting}
          onClose={() => setDeleting(null)}
          onDelete={() => {
            const { id } = deleting;
            deleted(id, deleting.at);
            update((s) => {
              s.items = s.items.filter((a) => a.id !== id);
            });
          }}
        />
      )}
    </>
  );
}
