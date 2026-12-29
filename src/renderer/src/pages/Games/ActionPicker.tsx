import { gamePictureURL } from "@/common/games/pictures";
import { READY_ACTIONS, ReadyAction } from "@/common/games/ready";
import { MinecraftEdition, ModGame } from "@/common/schemas";
import { gameCount, gameStepsText } from "@/common/util";
import { Btn, Modal } from "@/components";
import { useLanguage, useT } from "@/ui/i18n";
import styles from "./games.module.css";

type Props = {
  edition: MinecraftEdition | ModGame;
  // Nothing for an action to set up from scratch
  onPick: (ready?: ReadyAction) => void;
  onClose: () => void;
};

/**
 * A game's ready-made actions, each as its overlay shows it: its picture,
 * with how many it makes on the corner, and its name.
 */
export function ActionPicker({ edition, onPick, onClose }: Props) {
  const t = useT();
  const language = useLanguage();
  return (
    <Modal
      title={t("games.ready.title")}
      maxWidth="840px"
      onClose={onClose}
      footer={
        <>
          <Btn onClick={() => onPick()}>{t("games.ready.scratch")}</Btn>
          <Btn onClick={onClose}>{t("common.cancel")}</Btn>
        </>
      }
    >
      <ul className={styles.ready}>
        {READY_ACTIONS[edition].map((ready) => {
          const action = { edition, steps: ready.steps };
          const count = gameCount(action, language);
          return (
            <li key={ready.picture}>
              <button
                type="button"
                className={styles.ready_action}
                aria-label={gameStepsText(action, language)}
                onClick={() => onPick(ready)}
              >
                <span className={styles.ready_picture}>
                  <img src={gamePictureURL(ready.picture)} alt="" />
                  {count && <span className={styles.ready_count}>{count}</span>}
                </span>
                {gameStepsText(action, language, true)}
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
