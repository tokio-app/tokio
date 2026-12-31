import { cx } from "@/helper/cx";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ReactNode, useCallback, useRef } from "react";
import styles from "./virtuallist.module.css";

// A row's height, until it's measured: the scrollbar goes by it
const ROW_HEIGHT = 57.5;

// Its half pixel too, which the virtualizer's own measure rounds away. jsdom
// gives an offsetHeight alone.
const rowHeight = (row: Element) =>
  row.getBoundingClientRect().height ||
  (row instanceof HTMLElement ? row.offsetHeight : 0);

interface Props<T> {
  items: T[];
  // Outside the render, or the rows are measured again
  itemKey: (item: T) => string;
  row: (item: T, index: number) => ReactNode;
  label: string;
  className?: string;
  rowClassName: string;
}

/**
 * A panel that scrolls people's rows and draws the ones in view alone: a
 * profile keeps thousands of fans, and a LIVE all its gifters.
 */
export function VirtualList<T>({
  items,
  itemKey,
  row,
  label,
  className,
  rowClassName,
}: Props<T>) {
  const listRef = useRef<HTMLUListElement>(null);
  // Measured heights follow their item through a new list
  const getItemKey = useCallback(
    (index: number) => itemKey(items[index]),
    [items, itemKey],
  );
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => ROW_HEIGHT,
    measureElement: rowHeight,
    getItemKey,
    overscan: 5,
  });

  return (
    <ul ref={listRef} className={cx(styles.list, className)} aria-label={label}>
      {/* As tall as every row, which the drawn ones don't make it */}
      <li aria-hidden style={{ height: virtualizer.getTotalSize() }} />
      {virtualizer.getVirtualItems().map((item) => (
        <li
          key={item.key}
          ref={virtualizer.measureElement}
          data-index={item.index}
          className={cx(styles.row, rowClassName)}
          // Not a transform, which blurs the text at half a pixel
          style={{ top: item.start }}
          aria-setsize={items.length}
          aria-posinset={item.index + 1}
        >
          {row(items[item.index], item.index)}
        </li>
      ))}
    </ul>
  );
}
