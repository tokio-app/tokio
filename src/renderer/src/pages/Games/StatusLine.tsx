import { cx } from "@/helper";
import homeStyles from "@/pages/Home/home.module.css";
import styles from "./games.module.css";

type Props = {
  text: string;
  // Connected to this game, the one rose
  live?: boolean;
  error?: boolean;
  id?: string;
};

// A game's connection, a dot and a few words, as Home shows a platform's
export function StatusLine({ text, live, error, id }: Props) {
  return (
    <p
      id={id}
      className={cx(
        homeStyles.status,
        live && homeStyles.status_live,
        error && styles.status_error,
      )}
    >
      <span
        className={cx(
          homeStyles.dot,
          live && homeStyles.dot_live,
          error && styles.dot_error,
        )}
      />
      {text}
    </p>
  );
}
