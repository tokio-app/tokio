import { bestEnchantments } from "@/common/games/enchantments";
import {
  GAME_STEP_MAX_AMOUNT,
  GameAction,
  GameStep,
  MinecraftEdition,
  Profile,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  CommandResult,
  CustomGift,
  TOKIO_EVENTS,
} from "@/common/types";
import {
  COUNTED_HAZARDS,
  countedVariables,
  createAction,
  newRowTrigger,
  createStep,
  isRobloxGame,
  NETHERITE_ARMOR,
  rowVariables,
  samplePlatform,
} from "@/common/util";
import { usePlatforms } from "@/context/platforms";
import {
  Btn,
  Check,
  DeleteActionModal,
  EmoteOption,
  EmptyState,
  Input,
  NumberInput,
  Section,
  Select,
  tabPanel,
  Tabs,
  Toggle,
  TriggerFilter,
  TriggerSelect,
  useFocusAfterDelete,
  VariableList,
} from "@/components";
import {
  shownVariables,
  Updater,
  useIpcListener,
  useTranslationLanguage,
} from "@/hooks";
import { MessageKey } from "@/common/i18n";
import { rich, useLanguage, useOptions, useT } from "@/ui/i18n";
import { ReactNode, Ref, useId, useRef, useState } from "react";
import {
  FiCheck,
  FiChevronRight,
  FiCopy,
  FiPlay,
  FiPlus,
  FiTrash2,
  FiX,
} from "react-icons/fi";
import styles from "../games.module.css";
import {
  actionName,
  EDITIONS,
  enchantmentsText,
  GAME_TRIGGERS,
  HAZARDS,
  HELPS,
  ITEMS,
  MOBS,
  MORPH_LENGTHS,
  MORPH_MOBS,
  NETHERITE_KIT_ITEMS,
  STEP_KINDS,
  stepText,
  testSummary,
  TIMES,
  WEATHERS,
  withEdition,
  withText,
} from "../helper";

type Props = {
  actions: GameAction[];
  // The connected game's edition, whose tab shows when it connects
  connected?: MinecraftEdition;
  gifts: CustomGift[];
  emotes: EmoteOption[];
  update: Updater<Profile["games"]>;
};

export function ActionsSection({
  actions,
  connected,
  gifts,
  emotes,
  update,
}: Props) {
  const t = useT();
  const language = useLanguage();
  const platforms = usePlatforms();
  // The action waiting for the user to confirm it's deleted, by its place
  // in the tab's list
  const [deleting, setDeleting] = useState<{
    id: string;
    name: string;
    at: number;
  } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const deleted = useFocusAfterDelete(
    actions.map((action) => action.id),
    list,
    addRef,
  );
  // Asked once here, not by each action
  const translation = useTranslationLanguage();
  // Collapsed, the overlay below gets the room. Only while on the page.
  const [open, setOpen] = useState(true);
  const body = useId();
  const panelId = useId();
  // The edition whose actions show, which new ones take: the connected
  // game's, else Bedrock unless only Java has actions. A game that connects
  // turns to its own; one that leaves changes nothing.
  const [tab, setTab] = useState<MinecraftEdition>(
    () =>
      connected ??
      (actions.length > 0 && actions.every((a) => a.edition === "java")
        ? "java"
        : "bedrock"),
  );
  const [seen, setSeen] = useState(connected);
  if (connected !== seen) {
    setSeen(connected);
    if (connected) setTab(connected);
  }
  // A0 guard: Roblox actions get their own page; these tabs are Minecraft's
  const shown = actions.filter(
    (action): action is MinecraftAction => action.edition === tab,
  );

  return (
    <Section
      title={
        <button
          type="button"
          className={styles.collapse}
          aria-expanded={open}
          aria-controls={body}
          onClick={() => setOpen(!open)}
        >
          <FiChevronRight size={20} aria-hidden />
          {t("games.actions.title")}
        </button>
      }
      description={t("games.actions.description")}
    >
      <div id={body} className={styles.actions_body} hidden={!open}>
        <Tabs tabs={EDITIONS} value={tab} onChange={setTab} panelId={panelId} />
        {/* The edition's actions and its add button, spaced as the body */}
        <div {...tabPanel(panelId, tab)} className={styles.actions_body}>
          {shown.length === 0 ? (
            <EmptyState>{t("games.actions.empty")}</EmptyState>
          ) : (
            <ul ref={list} className={styles.actions}>
              {shown.map((action, at) => (
                <ActionItem
                  key={action.id}
                  action={action}
                  translation={translation}
                  gifts={gifts}
                  emotes={emotes}
                  onChange={(changed) => {
                    update((s) => {
                      const index = s.actions.findIndex(
                        (a) => a.id === changed.id,
                      );
                      if (index !== -1) s.actions[index] = changed;
                    });
                    // Its new edition's tab, so the action stays in view
                    if (
                      !isRobloxGame(changed.edition) &&
                      changed.edition !== tab
                    )
                      setTab(changed.edition);
                  }}
                  onDuplicate={() =>
                    update((s) => {
                      const index = s.actions.findIndex(
                        (a) => a.id === action.id,
                      );
                      const copy = structuredClone(action);
                      s.actions.splice(index + 1, 0, {
                        ...copy,
                        id: crypto.randomUUID(),
                      });
                    })
                  }
                  onRemove={() =>
                    setDeleting({
                      id: action.id,
                      name: actionName(action, gifts, language),
                      at,
                    })
                  }
                />
              ))}
            </ul>
          )}
          <Btn
            ref={addRef}
            className={styles.add}
            onClick={() =>
              update((s) => {
                s.actions.push(createAction(tab, newRowTrigger(platforms)));
              })
            }
          >
            <FiPlus size={20} />
            {t("games.actions.add")}
          </Btn>
        </div>
      </div>
      {deleting && (
        <DeleteActionModal
          item={deleting}
          onClose={() => setDeleting(null)}
          onDelete={() => {
            const { id } = deleting;
            deleted(id, deleting.at);
            update((s) => {
              s.actions = s.actions.filter((a) => a.id !== id);
            });
          }}
        />
      )}
    </Section>
  );
}

// A0 guard: the rows here are a Minecraft edition's
type MinecraftAction = GameAction & { edition: MinecraftEdition };

type ItemProps = {
  action: MinecraftAction;
  // The language Settings translates chat into, "" while it's off
  translation: string;
  gifts: CustomGift[];
  emotes: EmoteOption[];
  onChange: (action: GameAction) => void;
  onDuplicate: () => void;
  onRemove: () => void;
};

type TestResult = { results: CommandResult[]; error?: string };

// A test sends up to 100 commands; the last ones are enough to read
const RESULTS_SHOWN = 25;

// Numbers each Test across mounts, so a reply from before leaving the page
// can't match a new one
let requests = 0;

// A sentence with fields inside, its words in spans between them
const sentence = (message: string, fields: Record<string, ReactNode>) =>
  rich(message, fields).map((part, i) =>
    typeof part === "string"
      ? part.trim() && (
          <span key={i} className={styles.word}>
            {part.trim()}
          </span>
        )
      : part,
  );

function ActionItem({
  action,
  translation,
  gifts,
  emotes,
  onChange,
  onDuplicate,
  onRemove,
}: ItemProps) {
  const t = useT();
  const language = useLanguage();
  const triggers = useOptions(GAME_TRIGGERS);
  const kinds = useOptions(STEP_KINDS[action.edition]);
  const { trigger, steps } = action;
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  // The Test waiting for its reply
  const asked = useRef<number | null>(null);
  // The text field the variables go into: the last one focused, or the first
  const [focused, setFocused] = useState(-1);
  const textRef = useRef<HTMLInputElement>(null);
  const target =
    focused !== -1 && steps[focused] && stepText(steps[focused]) !== null
      ? focused
      : steps.findIndex((step) => stepText(step) !== null);
  const platforms = usePlatforms();
  // A gift on every gift runs once for each, it has no count to say, and the
  // row says only what its platforms fill.
  const variables = shownVariables(
    rowVariables(
      trigger.type === TOKIO_EVENTS.GIFT && trigger.every_gift
        ? countedVariables(trigger.type).filter((name) => name !== "count")
        : countedVariables(trigger.type),
      trigger,
      platforms,
    ),
    translation,
    platforms,
  );

  useIpcListener(APP_EVENTS_RESPONSE.TEST_GAME_ACTION, (res) => {
    if (!res || res.request !== asked.current) return;
    asked.current = null;
    setTesting(false);
    setResult({ results: res.results, error: res.error?.message });
  });

  const name = actionName(action, gifts, language);
  const setSteps = (next: GameStep[]) => onChange({ ...action, steps: next });
  const setStep = (index: number, step: GameStep) =>
    setSteps(steps.map((s, i) => (i === index ? step : s)));

  return (
    <li className={styles.action}>
      <div className={styles.action_header}>
        <Toggle
          aria-label={t("games.actions.enable", { name })}
          checked={action.enabled}
          onChange={(e) => onChange({ ...action, enabled: e.target.checked })}
        />
        <Select
          className={styles.edition_select}
          aria-label={t("games.actions.edition")}
          options={EDITIONS}
          value={action.edition}
          onChange={(edition) => onChange(withEdition(action, edition))}
        />
        <TriggerSelect
          className={styles.trigger}
          aria-label={t("games.actions.trigger")}
          options={triggers}
          trigger={trigger}
          onChange={(changed) => onChange({ ...action, trigger: changed })}
        />
        <div className={styles.filter}>
          {trigger.type === TOKIO_EVENTS.LIKE ? (
            // Counted as the countdown timer counts them, from all viewers
            <span className={styles.likes}>
              {sentence(t("games.actions.likesEvery"), {
                likes: (
                  <NumberInput
                    className={styles.amount}
                    aria-label={t("games.actions.likesPerRun")}
                    integer
                    min={1}
                    value={action.likes_every}
                    onChange={(likes_every) =>
                      onChange({ ...action, likes_every })
                    }
                  />
                ),
              })}
            </span>
          ) : (
            <TriggerFilter
              trigger={trigger}
              gifts={gifts}
              emotes={emotes}
              onChange={(changed) => onChange({ ...action, trigger: changed })}
            />
          )}
        </div>
        <div className={styles.action_buttons}>
          <Btn
            variant="icon"
            title={t("common.test")}
            aria-label={t("common.test")}
            loading={testing}
            disabled={steps.length === 0}
            onClick={() => {
              setTesting(true);
              asked.current = ++requests;
              window.api.emit(APP_EVENTS.TEST_GAME_ACTION, {
                request: asked.current,
                id: action.id,
                edition: action.edition,
                trigger: trigger.type,
                platform: samplePlatform(trigger, platforms),
                steps,
              });
            }}
          >
            <FiPlay size={20} />
          </Btn>
          <Btn
            variant="icon"
            title={t("games.actions.duplicate")}
            onClick={onDuplicate}
          >
            <FiCopy size={20} />
          </Btn>
          <Btn
            variant="icon"
            title={t("games.actions.remove")}
            aria-label={t("games.actions.removeNamed", { name })}
            onClick={onRemove}
          >
            <FiTrash2 size={20} />
          </Btn>
        </div>
      </div>

      {steps.length > 0 && (
        <ol className={styles.steps} aria-label={t("games.actions.steps")}>
          {steps.map((step, index) => (
            <li key={index} className={styles.step}>
              <Select
                className={styles.kind}
                aria-label={t("games.actions.step")}
                options={kinds}
                value={step.type}
                onChange={(kind) => {
                  if (kind !== step.type) setStep(index, createStep(kind));
                }}
              />
              <StepFields
                step={step}
                edition={action.edition}
                textRef={index === target ? textRef : undefined}
                onFocusText={() => setFocused(index)}
                onChange={(changed) => setStep(index, changed)}
              />
              <Btn
                variant="icon"
                className={styles.remove_step}
                title={t("games.actions.removeStep")}
                onClick={() => {
                  setSteps(steps.filter((_, i) => i !== index));
                  setFocused((f) => (f === index ? -1 : f > index ? f - 1 : f));
                }}
              >
                <FiX size={18} />
              </Btn>
            </li>
          ))}
        </ol>
      )}

      <div className={styles.action_footer}>
        <Btn onClick={() => setSteps([...steps, createStep("spawn")])}>
          <FiPlus size={16} /> {t("games.actions.addStep")}
        </Btn>
        {target !== -1 && (
          <VariableList
            variables={variables}
            inputRef={textRef}
            value={stepText(steps[target]) ?? ""}
            onChange={(text) => setStep(target, withText(steps[target], text))}
            empty={t("common.noVariables")}
          />
        )}
      </div>

      {result && (
        <div className={styles.results}>
          {result.error && (
            <p className={styles.result_error}>{result.error}</p>
          )}
          {/* A test that ran says how many commands did, 0 for steps
              that make none; a failed one has its error */}
          {(result.results.length > 0 || !result.error) && (
            // Opens with the first results; once folded, later tests keep it
            <details open className={styles.result_log}>
              <summary className={styles.result_summary}>
                <FiChevronRight size={16} />
                {testSummary(result.results, language)}
              </summary>
              {result.results.length > RESULTS_SHOWN && (
                <p className={styles.result_note}>
                  {t("games.test.lastShown", { shown: String(RESULTS_SHOWN) })}
                </p>
              )}
              <ul className={styles.result_list}>
                {result.results.slice(-RESULTS_SHOWN).map((r, index) => (
                  <li
                    key={index}
                    className={r.ok ? styles.result : styles.result_failed}
                  >
                    {r.ok ? (
                      <FiCheck
                        role="img"
                        aria-label={t("games.test.okLabel")}
                        size={16}
                      />
                    ) : (
                      <FiX
                        role="img"
                        aria-label={t("games.test.failedLabel")}
                        size={16}
                      />
                    )}
                    <div className={styles.result_text}>
                      <code className={styles.result_command}>{r.command}</code>
                      <span className={styles.result_message}>{r.message}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </li>
  );
}

// The hazards that last the duration set
const EFFECT_HAZARDS: string[] = ["freeze", "lights_out", "dizzy"];

// A TNT's fuse. Bedrock's TNT has only two fuses, said after it.
function fuseText(edition: MinecraftEdition, fuse: number): MessageKey {
  if (edition !== "bedrock") return "games.step.fuse";
  return fuse <= 2
    ? "games.step.fuseBedrockShort"
    : "games.step.fuseBedrockLong";
}

type FieldsProps = {
  step: GameStep;
  // Whose mobs and items to list
  edition: MinecraftEdition;
  // On the text field the variables go into
  textRef?: Ref<HTMLInputElement>;
  onFocusText: () => void;
  onChange: (step: GameStep) => void;
};

// The rest of the step's sentence, after its kind
function StepFields({
  step,
  edition,
  textRef,
  onFocusText,
  onChange,
}: FieldsProps) {
  const t = useT();
  const weathers = useOptions(WEATHERS);
  const times = useOptions(TIMES);
  const hazards = useOptions(HAZARDS[edition]);
  const helps = useOptions(HELPS);
  const lengths = useOptions(MORPH_LENGTHS);
  const language = useLanguage();
  switch (step.type) {
    case "spawn":
      return (
        <>
          <Select
            searchable
            className={styles.thing}
            aria-label={t("games.step.mob")}
            options={MOBS[edition]}
            value={step.mob}
            onChange={(mob) => onChange({ ...step, mob })}
          />
          <Amount
            value={step.amount}
            onChange={(amount) => onChange({ ...step, amount })}
          />
          <span className={styles.word}>{t("games.step.named")}</span>
          <Input
            ref={textRef}
            className={styles.name}
            aria-label={t("common.name")}
            placeholder={t("games.overlay.noName")}
            value={step.name}
            onFocus={onFocusText}
            onChange={(e) => onChange({ ...step, name: e.target.value })}
          />
        </>
      );
    case "morph":
      return (
        <>
          <Select
            searchable
            className={styles.thing}
            aria-label={t("games.step.mob")}
            options={MORPH_MOBS}
            value={step.mob}
            onChange={(mob) => onChange({ ...step, mob })}
          />
          <Select
            className={styles.thing}
            aria-label={t("games.step.morphLength")}
            options={lengths}
            value={step.seconds === null ? "until" : "for"}
            onChange={(length) =>
              onChange({
                ...step,
                seconds: length === "for" ? (step.seconds ?? 30) : null,
              })
            }
          />
          {step.seconds !== null &&
            sentence(t("games.step.seconds"), {
              seconds: (
                <NumberInput
                  className={styles.amount}
                  aria-label={t("common.durationSeconds")}
                  integer
                  min={1}
                  max={600}
                  value={step.seconds}
                  onChange={(seconds) => onChange({ ...step, seconds })}
                />
              ),
            })}
        </>
      );
    case "unmorph":
      return null;
    case "give":
      return (
        <>
          <Select
            searchable
            className={styles.thing}
            aria-label={t("games.step.item")}
            options={ITEMS[edition]}
            value={step.item}
            onChange={(item) => onChange({ ...step, item })}
          />
          <Amount
            value={step.amount}
            onChange={(amount) => onChange({ ...step, amount })}
          />
          {edition === "java" && bestEnchantments(step.item).length > 0 && (
            <Enchanted
              items={[step.item]}
              checked={step.enchanted}
              onChange={(enchanted) => onChange({ ...step, enchanted })}
            />
          )}
          <Replace
            checked={step.replace}
            onChange={(replace) => onChange({ ...step, replace })}
          />
        </>
      );
    case "weather":
      return (
        <Select
          className={styles.thing}
          aria-label={t("games.steps.weather")}
          options={weathers}
          value={step.weather}
          onChange={(weather) => onChange({ ...step, weather })}
        />
      );
    case "time":
      return (
        <Select
          className={styles.thing}
          aria-label={t("games.steps.time")}
          options={times}
          value={step.time}
          onChange={(time) => onChange({ ...step, time })}
        />
      );
    case "hazard":
      return (
        <>
          <Select
            className={styles.thing}
            aria-label={t("games.steps.hazard")}
            options={hazards}
            value={step.hazard}
            onChange={(hazard) => onChange({ ...step, hazard })}
          />
          {COUNTED_HAZARDS.includes(step.hazard) && (
            <Amount
              value={step.amount}
              onChange={(amount) => onChange({ ...step, amount })}
            />
          )}
          {(step.hazard === "tnt" || step.hazard === "tnt_ring") &&
            sentence(t(fuseText(edition, step.fuse)), {
              fuse: (
                <NumberInput
                  className={styles.amount}
                  aria-label={t("games.step.fuseLabel")}
                  min={0}
                  max={30}
                  step={0.5}
                  value={step.fuse}
                  onChange={(fuse) => onChange({ ...step, fuse })}
                />
              ),
            })}
          {(step.hazard === "launch" || step.hazard === "launch_water") &&
            sentence(t("games.step.launch"), {
              height: (
                <NumberInput
                  className={styles.amount}
                  aria-label={t("games.step.heightLabel")}
                  integer
                  min={5}
                  max={300}
                  value={step.height}
                  onChange={(height) => onChange({ ...step, height })}
                />
              ),
              seconds: (
                <NumberInput
                  className={styles.amount}
                  aria-label={t("games.step.secondsLabel")}
                  integer
                  min={1}
                  max={10}
                  value={step.seconds}
                  onChange={(seconds) => onChange({ ...step, seconds })}
                />
              ),
            })}
          {EFFECT_HAZARDS.includes(step.hazard) &&
            sentence(t("games.step.duration"), {
              duration: (
                <NumberInput
                  className={styles.amount}
                  aria-label={t("common.durationSeconds")}
                  integer
                  min={1}
                  max={120}
                  value={step.duration}
                  onChange={(duration) => onChange({ ...step, duration })}
                />
              ),
            })}
          {step.hazard === "random_teleport" &&
            sentence(t("games.step.teleport"), {
              distance: (
                <NumberInput
                  className={styles.amount}
                  aria-label={t("games.step.distanceLabel")}
                  integer
                  min={10}
                  max={10_000}
                  value={step.distance}
                  onChange={(distance) => onChange({ ...step, distance })}
                />
              ),
            })}
          {step.hazard === "hole" &&
            sentence(t("games.step.hole"), {
              depth: (
                <NumberInput
                  className={styles.amount}
                  aria-label={t("games.step.depthLabel")}
                  integer
                  min={1}
                  max={64}
                  value={step.depth}
                  onChange={(depth) => onChange({ ...step, depth })}
                />
              ),
            })}
        </>
      );
    case "help":
      return (
        <>
          <Select
            className={styles.thing}
            aria-label={t("games.steps.help")}
            options={helps}
            value={step.help}
            onChange={(help) => onChange({ ...step, help })}
          />
          {edition === "java" && step.help === "netherite_armor" && (
            <Enchanted
              items={NETHERITE_ARMOR}
              checked={step.enchanted}
              onChange={(enchanted) => onChange({ ...step, enchanted })}
            />
          )}
          {step.help === "netherite_kit" && (
            <>
              <Replace
                checked={step.replace}
                onChange={(replace) => onChange({ ...step, replace })}
              />
              {/* Always enchanted, on Java */}
              {edition === "java" && (
                <p className={styles.enchantments}>
                  {enchantmentsText(NETHERITE_KIT_ITEMS, language)}
                </p>
              )}
            </>
          )}
          {/* Armor, the kit and the heal are given at once; the rest are
              effects */}
          {!["netherite_armor", "netherite_kit", "heal"].includes(step.help) &&
            sentence(t("games.step.duration"), {
              duration: (
                <NumberInput
                  className={styles.amount}
                  aria-label={t("common.durationSeconds")}
                  integer
                  min={1}
                  max={600}
                  value={step.duration}
                  onChange={(duration) => onChange({ ...step, duration })}
                />
              ),
            })}
        </>
      );
    // A0 guard: Roblox's steps aren't on Minecraft's rows
    case "explosion":
    case "launch":
    case "effect":
    case "reset":
    case "heal":
    case "message":
    case "event":
      return null;
    default:
      return (
        <Input
          ref={textRef}
          className={styles.command}
          aria-label={t("games.steps.command")}
          placeholder={t("games.step.commandPlaceholder")}
          spellCheck={false}
          value={step.command}
          onFocus={onFocusText}
          onChange={(e) => onChange({ ...step, command: e.target.value })}
        />
      );
  }
}

// Java's only: Bedrock can't enchant what it gives. Checked, the
// enchantments the items get show on their own line under the step.
function Enchanted({
  items,
  checked,
  onChange,
}: {
  items: readonly string[];
  checked: boolean;
  onChange: (enchanted: boolean) => void;
}) {
  const t = useT();
  const language = useLanguage();
  const list = useId();
  return (
    <>
      <Check
        label={t("games.step.enchanted")}
        checked={checked}
        aria-describedby={checked ? list : undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
      {checked && (
        <p id={list} className={styles.enchantments}>
          {enchantmentsText(items, language)}
        </p>
      )}
    </>
  );
}

// Takes the player's own of the items first, so gifts don't fill their
// inventory
function Replace({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (replace: boolean) => void;
}) {
  const t = useT();
  return (
    <Check
      label={t("games.step.replace")}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

function Amount({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const t = useT();
  return (
    <>
      <span className={styles.word}>×</span>
      <NumberInput
        className={styles.amount}
        aria-label={t("games.step.amount")}
        integer
        min={1}
        max={GAME_STEP_MAX_AMOUNT}
        value={value}
        onChange={onChange}
      />
    </>
  );
}
