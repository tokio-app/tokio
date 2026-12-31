import { bestEnchantments } from "@/common/games/enchantments";
import {
  GAME_STEP_MAX_AMOUNT,
  GameAction,
  GameId,
  GameStep,
  MinecraftEdition,
  MOD_STEP_MAX_AMOUNT,
  ModGame,
  Profile,
  ROBLOX_GIVE_MAX_AMOUNT,
} from "@/common/schemas";
import {
  APP_EVENTS,
  APP_EVENTS_RESPONSE,
  CommandResult,
  CustomGift,
  RobloxGameInfo,
  TOKIO_EVENTS,
} from "@/common/types";
import {
  COUNTED_HAZARDS,
  countedVariables,
  createAction,
  newRowTrigger,
  createModStep,
  createStep,
  isModGame,
  isRobloxGame,
  MOD_ACTIONS,
  modAction,
  ModUnit,
  NETHERITE_ARMOR,
  ROBLOX_MAX_STEPS,
  rowVariables,
  samplePlatform,
  StepKind,
} from "@/common/util";
import { usePlatforms } from "@/context/platforms";
import {
  Btn,
  Check,
  DeleteActionModal,
  EmoteOption,
  EmptyState,
  NumberInput,
  Section,
  Select,
  SettledInput,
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
import {
  ReactNode,
  Ref,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  FiCheck,
  FiChevronRight,
  FiCopy,
  FiPlay,
  FiPlus,
  FiTrash2,
  FiX,
} from "react-icons/fi";
import { ActionPicker } from "../ActionPicker";
import styles from "../games.module.css";
import {
  actionName,
  createRobloxStep,
  EDITIONS,
  enchantmentsText,
  GAME_TRIGGERS,
  HAZARDS,
  HELPS,
  isMinecraftEdition,
  ITEMS,
  MOBS,
  MORPH_LENGTHS,
  MORPH_MOBS,
  NETHERITE_KIT_ITEMS,
  ROBLOX_EFFECT_OPTIONS,
  ROBLOX_STEP_KINDS,
  STEP_KINDS,
  stepText,
  testSummary,
  TIMES,
  WEATHERS,
  withEdition,
  withText,
} from "../helper";

type Props = {
  // The game whose page this is, and its actions only
  game: GameId;
  actions: GameAction[];
  // Minecraft's connected edition, whose tab shows when it connects
  connected?: MinecraftEdition;
  // A Roblox game's models, tools and events, once the relay listed them
  info?: RobloxGameInfo;
  gifts: CustomGift[];
  emotes: EmoteOption[];
  update: Updater<Profile["games"]>;
};

export function ActionsSection({
  game,
  actions,
  connected,
  info,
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
  // The ready-made actions are open
  const [picking, setPicking] = useState(false);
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
  // Minecraft's editions take tabs; a Roblox game is one edition
  const minecraft = game === "minecraft";
  const edition = minecraft ? tab : game;
  const shown = minecraft
    ? actions.filter((action) => action.edition === tab)
    : actions;
  const add = (action: GameAction) =>
    update((s) => {
      s.actions.push(action);
    });
  const trigger = newRowTrigger(platforms);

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
        {minecraft && (
          <Tabs
            tabs={EDITIONS}
            value={tab}
            onChange={setTab}
            panelId={panelId}
          />
        )}
        {/* The edition's actions and its add button, spaced as the body */}
        <div
          {...(minecraft && tabPanel(panelId, tab))}
          className={styles.actions_body}
        >
          {shown.length === 0 ? (
            <EmptyState>{t("games.actions.empty")}</EmptyState>
          ) : (
            <ul ref={list} className={styles.actions}>
              {shown.map((action, at) => (
                <ActionItem
                  key={action.id}
                  action={action}
                  info={info}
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
                      isMinecraftEdition(changed.edition) &&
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
            // Tokio's Roblox games have none ready-made
            onClick={() =>
              isRobloxGame(edition)
                ? add(createAction(edition, trigger))
                : setPicking(true)
            }
          >
            <FiPlus size={20} />
            {t("games.actions.add")}
          </Btn>
        </div>
      </div>
      {picking && !isRobloxGame(edition) && (
        <ActionPicker
          edition={edition}
          onPick={(step) => {
            setPicking(false);
            add(createAction(edition, trigger, step));
          }}
          onClose={() => setPicking(false)}
        />
      )}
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

type ItemProps = {
  action: GameAction;
  info?: RobloxGameInfo;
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

// A mod game answers in milliseconds. After this it's paused or busy, and main
// keeps trying for a while (MOD_TEST_WAIT_MS)
const WAITING_MS = 1500;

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
  info,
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
  const { edition, trigger, steps } = action;
  const roblox = isRobloxGame(edition);
  // A mod game's steps are each one of its actions, with no kinds
  const mod = isModGame(edition);
  const kinds = useOptions<{ value: StepKind; label: MessageKey }>(
    isMinecraftEdition(edition) ? STEP_KINDS[edition] : ROBLOX_STEP_KINDS,
  );
  const full = roblox && steps.length >= ROBLOX_MAX_STEPS;
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  // The Test waiting for its reply
  const asked = useRef<number | null>(null);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!testing || !mod) return undefined;
    const timer = setTimeout(() => {
      setWaiting(true);
      setResult(null);
    }, WAITING_MS);
    return () => {
      clearTimeout(timer);
      setWaiting(false);
    };
  }, [testing, mod]);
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
        {/* Roblox and mod games are their own pages; Minecraft's editions
            switch */}
        {isMinecraftEdition(edition) && (
          <Select
            className={styles.edition_select}
            aria-label={t("games.actions.edition")}
            options={EDITIONS}
            value={edition}
            onChange={(edition) => onChange(withEdition(action, edition))}
          />
        )}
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
                    settle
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
              {!mod && (
                <Select
                  className={styles.kind}
                  aria-label={t("games.actions.step")}
                  options={kinds}
                  value={step.type}
                  onChange={(kind) => {
                    if (kind === step.type) return;
                    setStep(
                      index,
                      roblox ? createRobloxStep(kind, info) : createStep(kind),
                    );
                  }}
                />
              )}
              {isModGame(edition) ? (
                <ModStepFields
                  game={edition}
                  step={step}
                  onChange={(changed) => setStep(index, changed)}
                />
              ) : isRobloxGame(edition) ? (
                <RobloxStepFields
                  step={step}
                  info={info}
                  textRef={index === target ? textRef : undefined}
                  onFocusText={() => setFocused(index)}
                  onChange={(changed) => setStep(index, changed)}
                />
              ) : (
                <StepFields
                  step={step}
                  edition={edition}
                  textRef={index === target ? textRef : undefined}
                  onFocusText={() => setFocused(index)}
                  onChange={(changed) => setStep(index, changed)}
                />
              )}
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
        <Btn
          disabled={full}
          title={
            full
              ? t("games.actions.maxSteps", { max: String(ROBLOX_MAX_STEPS) })
              : undefined
          }
          onClick={() =>
            setSteps([
              ...steps,
              isModGame(edition)
                ? createModStep(edition)
                : createStep(roblox ? "message" : "spawn"),
            ])
          }
        >
          <FiPlus size={16} /> {t("games.actions.addStep")}
        </Btn>
        {target !== -1 && (
          <VariableList
            variables={variables}
            inputRef={textRef}
            value={stepText(steps[target]) ?? ""}
            onChange={(text) => {
              // The field shows what's typed until it's left. The list gives
              // it the focus back.
              textRef.current?.blur();
              setStep(target, withText(steps[target], text));
            }}
            empty={t("common.noVariables")}
          />
        )}
      </div>

      {waiting && (
        <p className={styles.results} role="status">
          {t("games.test.waiting")}
        </p>
      )}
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
                {testSummary(result.results, language, roblox || mod)}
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
          <SpawnRest
            step={step}
            textRef={textRef}
            onFocusText={onFocusText}
            onChange={onChange}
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
                  settle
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
                  settle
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
                  settle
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
                  settle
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
                  settle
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
                  settle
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
                  settle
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
                  settle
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
    // Roblox's steps are only on a Roblox game's rows
    case "explosion":
    case "launch":
    case "effect":
    case "reset":
    case "heal":
    case "message":
    case "event":
    // and a mod game's only on its own
    case "mod":
      return null;
    default:
      return (
        <SettledInput
          ref={textRef}
          className={styles.command}
          aria-label={t("games.steps.command")}
          placeholder={t("games.step.commandPlaceholder")}
          spellCheck={false}
          value={step.command}
          onFocus={onFocusText}
          onChange={(command) => onChange({ ...step, command })}
        />
      );
  }
}

// A spawn step's amount and name, after its mob or model
function SpawnRest({
  step,
  textRef,
  onFocusText,
  onChange,
}: Omit<FieldsProps, "step" | "edition"> & {
  step: Extract<GameStep, { type: "spawn" }>;
}) {
  const t = useT();
  return (
    <>
      <Amount
        value={step.amount}
        onChange={(amount) => onChange({ ...step, amount })}
      />
      <span className={styles.word}>{t("games.step.named")}</span>
      <SettledInput
        ref={textRef}
        className={styles.name}
        aria-label={t("common.name")}
        placeholder={t("games.overlay.noName")}
        value={step.name}
        onFocus={onFocusText}
        onChange={(name) => onChange({ ...step, name })}
      />
    </>
  );
}

// The rest of a Roblox step's sentence. Its models, tools and events are
// the place's own, from what the game listed.
function RobloxStepFields({
  step,
  info,
  textRef,
  onFocusText,
  onChange,
}: Omit<FieldsProps, "edition"> & { info?: RobloxGameInfo }) {
  const t = useT();
  const language = useLanguage();
  const effects = useOptions(ROBLOX_EFFECT_OPTIONS);
  const names = (list?: string[]) =>
    list?.map((name) => ({ value: name, label: name }));
  switch (step.type) {
    case "message":
      return (
        <SettledInput
          ref={textRef}
          className={styles.message}
          aria-label={t("games.robloxStep.message")}
          placeholder={t("games.robloxStep.messagePlaceholder")}
          value={step.text}
          onFocus={onFocusText}
          onChange={(text) => onChange({ ...step, text })}
        />
      );
    case "spawn":
      return (
        <>
          <PlaceName
            label={t("games.robloxStep.model")}
            options={names(info?.models)}
            value={step.mob}
            onChange={(mob) => onChange({ ...step, mob })}
          />
          <SpawnRest
            step={step}
            textRef={textRef}
            onFocusText={onFocusText}
            onChange={onChange}
          />
        </>
      );
    case "give":
      return (
        <>
          <PlaceName
            label={t("games.robloxStep.tool")}
            options={names(info?.tools)}
            value={step.item}
            onChange={(item) => onChange({ ...step, item })}
          />
          <Amount
            value={step.amount}
            max={ROBLOX_GIVE_MAX_AMOUNT}
            onChange={(amount) => onChange({ ...step, amount })}
          />
        </>
      );
    case "explosion":
      return (
        <Check
          label={t("games.robloxStep.deadly")}
          checked={step.kill}
          onChange={(e) => onChange({ ...step, kill: e.target.checked })}
        />
      );
    case "launch":
      return sentence(t("games.robloxStep.launch"), {
        height: (
          <NumberInput
            settle
            className={styles.amount}
            aria-label={t("games.robloxStep.heightLabel")}
            integer
            min={5}
            max={200}
            value={step.height}
            onChange={(height) => onChange({ ...step, height })}
          />
        ),
      });
    case "effect":
      return (
        <>
          <Select
            className={styles.thing}
            aria-label={t("roblox.steps.effect")}
            options={effects}
            value={step.effect}
            onChange={(effect) => onChange({ ...step, effect })}
          />
          {sentence(t("games.step.duration"), {
            duration: (
              <NumberInput
                settle
                className={styles.amount}
                aria-label={t("common.durationSeconds")}
                integer
                min={1}
                max={120}
                value={step.seconds}
                onChange={(seconds) => onChange({ ...step, seconds })}
              />
            ),
          })}
        </>
      );
    case "event":
      return (
        <>
          <PlaceName
            label={t("games.robloxStep.event")}
            options={info?.events.map(({ id, label }) => ({
              value: id,
              label: language.split("-")[0] === "es" ? label.es : label.en,
            }))}
            value={step.event}
            onChange={(event) => onChange({ ...step, event })}
          />
          {/* Only for an event that shows it, when the game says which */}
          {info?.events.find(({ id }) => id === step.event)?.text !== false && (
            <SettledInput
              ref={textRef}
              className={styles.name}
              aria-label={t("games.robloxStep.eventText")}
              placeholder={t("games.overlay.noText")}
              value={step.text}
              onFocus={onFocusText}
              onChange={(text) => onChange({ ...step, text })}
            />
          )}
        </>
      );
    // Reset and heal take nothing; Minecraft's steps aren't offered here
    default:
      return null;
  }
}

// A mod game's step: one of its actions, with an amount for those that take
// one. The amount stays when the action changes.
// A unit's sentence around the amount's field, the field's name in it, and
// its label
const MOD_UNIT_FIELDS: Record<
  ModUnit,
  { text: MessageKey; field: string; label: MessageKey }
> = {
  seconds: {
    text: "games.step.seconds",
    field: "seconds",
    label: "common.durationSeconds",
  },
  euros: {
    text: "mods.amount.euros",
    field: "amount",
    label: "mods.amount.eurosLabel",
  },
  dollars: {
    text: "mods.amount.dollars",
    field: "amount",
    label: "mods.amount.dollarsLabel",
  },
  percent: {
    text: "mods.amount.percent",
    field: "amount",
    label: "mods.amount.percentLabel",
  },
};

function ModStepFields({
  game,
  step,
  onChange,
}: {
  game: ModGame;
  step: GameStep;
  onChange: (step: GameStep) => void;
}) {
  const t = useT();
  const options = useMemo(
    () => MOD_ACTIONS[game].map(({ id, name }) => ({ value: id, label: name })),
    [game],
  );
  const holiday = t("games.modStep.holiday");
  const actions = useOptions(options).map((option) =>
    modAction(game, option.value)?.holiday
      ? { ...option, label: `${option.label} (${holiday})` }
      : option,
  );
  const amount = step.type === "mod" ? step.amount : 1;
  const picked = step.type === "mod" ? step.action : undefined;
  const known = picked === undefined ? undefined : modAction(game, picked);
  const max = known?.max ?? MOD_STEP_MAX_AMOUNT;
  const setAmount = (changed: number) => {
    if (picked !== undefined) {
      onChange({ type: "mod", action: picked, amount: changed });
    }
  };
  return (
    <>
      <Select
        className={styles.mod_action}
        aria-label={t("games.modStep.action")}
        searchable
        options={actions}
        value={picked}
        onChange={(id) =>
          onChange({
            type: "mod",
            action: id,
            // Within the new action's most, which the game would refuse
            amount: Math.min(
              amount,
              modAction(game, id)?.max ?? MOD_STEP_MAX_AMOUNT,
            ),
          })
        }
      />
      {known?.unit
        ? sentence(t(MOD_UNIT_FIELDS[known.unit].text), {
            [MOD_UNIT_FIELDS[known.unit].field]: (
              <NumberInput
                settle
                className={styles.mod_amount}
                aria-label={t(MOD_UNIT_FIELDS[known.unit].label)}
                integer
                min={1}
                max={max}
                value={amount}
                onChange={setAmount}
              />
            ),
          })
        : known?.amount && (
            <Amount
              className={styles.mod_amount}
              value={amount}
              max={max}
              onChange={setAmount}
            />
          )}
    </>
  );
}

// A model, tool or event of the place: picked from what the game listed,
// typed until it lists any. A saved one it no longer lists stays picked.
function PlaceName({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options?: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useT();
  if (!options?.length) {
    return (
      <SettledInput
        className={styles.thing}
        aria-label={label}
        placeholder={t("games.robloxStep.typeName")}
        spellCheck={false}
        value={value}
        onChange={onChange}
      />
    );
  }
  const listed =
    !value || options.some((option) => option.value === value)
      ? options
      : [...options, { value, label: value }];
  return (
    <Select
      searchable
      className={styles.thing}
      aria-label={label}
      options={listed}
      value={value || undefined}
      onChange={onChange}
    />
  );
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
  max = GAME_STEP_MAX_AMOUNT,
  className = styles.amount,
  onChange,
}: {
  value: number;
  max?: number;
  className?: string;
  onChange: (value: number) => void;
}) {
  const t = useT();
  return (
    <>
      <span className={styles.word}>×</span>
      <NumberInput
        settle
        className={className}
        aria-label={t("games.step.amount")}
        integer
        min={1}
        max={max}
        value={value}
        onChange={onChange}
      />
    </>
  );
}
