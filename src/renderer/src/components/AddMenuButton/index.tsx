import { cx } from "@/helper/cx";
import { useMenu } from "@/hooks";
import { ComponentProps, ReactNode } from "react";
import { FiPlus } from "react-icons/fi";
import { Btn } from "../Elements";
import styles from "./addmenubutton.module.css";

interface Props {
  // What the button and its menu are named
  label: string;
  menu: ReturnType<typeof useMenu>;
  iconSize?: number;
  // The menu's own, its class for what differs on the page: its side, its
  // width or its rows
  menuProps?: ComponentProps<"div">;
  // The menu's items, as buttons, while it's open
  children: ReactNode;
}

/**
 * A `+` icon button that opens a menu under it, on a section's title row. A
 * disclosure, like the bell's: its items are buttons Tab reaches, with no
 * arrow keys, so it says neither `menu` nor `menuitem`.
 */
export function AddMenuButton({
  label,
  menu,
  iconSize = 20,
  menuProps,
  children,
}: Props) {
  return (
    <div className={styles.anchor} ref={menu.ref} onKeyDown={menu.onKeyDown}>
      <Btn
        ref={menu.toggleRef}
        variant="icon"
        title={label}
        aria-label={label}
        aria-expanded={menu.open}
        onClick={menu.toggle}
      >
        <FiPlus size={iconSize} />
      </Btn>
      {menu.open && (
        <div {...menuProps} className={cx(styles.menu, menuProps?.className)}>
          {children}
        </div>
      )}
    </div>
  );
}
