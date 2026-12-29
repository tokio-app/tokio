import { gamePictureURL } from "@/common/games/pictures";
import { MessageKey } from "@/common/i18n";
import { GameStep, MinecraftEdition, ModGame } from "@/common/schemas";
import {
  gameCount,
  gameStepsText,
  isModGame,
  modAction,
  stepPicture,
} from "@/common/util";
import {
  Btn,
  EmptyState,
  Modal,
  SearchToggle,
  tabPanel,
  Tabs,
} from "@/components";
import { cx } from "@/helper/cx";
import { useLanguage, useT } from "@/ui/i18n";
import { Fragment, useId, useMemo, useState } from "react";
import styles from "./games.module.css";
import { readyGroups } from "./ready";

type Props = {
  edition: MinecraftEdition | ModGame;
  // Nothing for an action to set up from scratch
  onPick: (step?: GameStep) => void;
  onClose: () => void;
};

const keyOf = (step: GameStep) => JSON.stringify(step);

/**
 * A game's ready-made actions, each as its overlay shows it: its picture,
 * with how many it makes on the corner, and its name. A tab for its best and
 * one per group, and a search that looks through them all.
 */
export function ActionPicker({ edition, onPick, onClose }: Props) {
  const t = useT();
  const language = useLanguage();
  const id = useId();
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState<MessageKey>("games.ready.best");
  const groups = useMemo(() => readyGroups(edition), [edition]);
  const nameOf = (step: GameStep, counted = false) =>
    gameStepsText({ edition, steps: [step] }, language, counted);

  const needle = search.trim().toLowerCase();
  // No tab is the search's: it finds in all of them
  const tab = needle ? null : opened;
  const [best, ...rest] = groups;
  const elsewhere = new Set(rest.flatMap(({ steps }) => steps.map(keyOf)));
  const shown = needle
    ? groups
        .map((group) => ({
          ...group,
          steps: group.steps.filter(
            (step) =>
              nameOf(step, true).toLowerCase().includes(needle) &&
              // Most of the best are in another group too, which finds them
              (group !== best || !elsewhere.has(keyOf(step))),
          ),
        }))
        .filter(({ steps }) => steps.length > 0)
    : groups.filter(({ name }) => name === opened);

  return (
    <Modal
      title={t("games.ready.title")}
      maxWidth="920px"
      onClose={onClose}
      actions={
        <SearchToggle
          placeholder={t("games.ready.search")}
          value={search}
          onChange={setSearch}
        />
      }
      footer={
        <>
          <Btn onClick={() => onPick()}>{t("games.ready.scratch")}</Btn>
          <Btn onClick={onClose}>{t("common.cancel")}</Btn>
        </>
      }
    >
      <Tabs
        tabs={groups.map(({ name }) => ({ value: name, label: t(name) }))}
        value={tab}
        onChange={(name) => {
          setSearch("");
          setOpened(name);
        }}
        panelId={id}
      />
      {/* Another tab starts from its top */}
      <div key={tab} {...tabPanel(id, tab)} className={styles.ready_groups}>
        {shown.length === 0 && (
          <EmptyState>{t("games.ready.notFound")}</EmptyState>
        )}
        {shown.map((group) => (
          <Fragment key={group.name}>
            {needle && <h3 className={styles.ready_title}>{t(group.name)}</h3>}
            <ul
              className={cx(
                styles.ready,
                // Enabled, disabled, lent and taken away: a tool to a row
                group.name === "games.groups.tools" && styles.ready_tools,
              )}
              aria-label={t(group.name)}
            >
              {group.steps.map((step) => {
                const picture = stepPicture(edition, step);
                const count = gameCount({ edition, steps: [step] }, language);
                // The holiday event's own group says so already
                const holiday =
                  group.name !== "games.groups.holiday" &&
                  step.type === "mod" &&
                  isModGame(edition) &&
                  modAction(edition, step.action)?.holiday;
                const note = holiday && t("games.modStep.holiday");
                const name = nameOf(step);
                return (
                  <li key={keyOf(step)}>
                    <button
                      type="button"
                      className={styles.ready_action}
                      aria-label={note ? `${name} (${note})` : name}
                      onClick={() => onPick(step)}
                    >
                      <span className={styles.ready_picture}>
                        {picture && (
                          <img src={gamePictureURL(picture)} alt="" />
                        )}
                        {count && (
                          <span className={styles.ready_count}>{count}</span>
                        )}
                      </span>
                      <span>
                        {nameOf(step, true)}
                        {note && (
                          <span className={styles.ready_note}>{note}</span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Fragment>
        ))}
      </div>
    </Modal>
  );
}
