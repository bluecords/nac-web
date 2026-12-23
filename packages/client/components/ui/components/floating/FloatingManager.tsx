/* eslint-disable solid/reactivity */
import { useFloating } from "solid-floating-ui";
import {
  For,
  Match,
  Show,
  Switch,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import { Portal } from "solid-js/web";
import { Motion, Presence } from "solid-motionone";

import { autoUpdate, flip, offset, shift } from "@floating-ui/dom";

import { Keybind, KeybindAction } from "@revolt/keybinds";

import {
  FloatingElement,
  consumeSuppressedDocumentClick,
  floatingElements,
  isDocumentClickSuppressed,
} from "../../directives";

import { useBackLayer } from "../utils/backLayers";

import { dismissFloatingElements } from ".";
import { AutoComplete } from "./AutoComplete";
import { TooltipBase } from "./Tooltip";
import { UserCard } from "./UserCard";

/**
 * Render the actual floating elements
 */
export function FloatingManager() {
  let mouseX = 0,
    mouseY = 0;

  /**
   * Keep track of last mouse position at all times
   */
  function onMouseMove({ clientX, clientY }: MouseEvent) {
    mouseX = clientX;
    mouseY = clientY;
  }

  onMount(() => document.addEventListener("mousemove", onMouseMove));
  onCleanup(() => document.removeEventListener("mousemove", onMouseMove));

  /**
   * Whether a floating element is visible
   */
  function anyVisible() {
    return floatingElements().find((el) => el.show());
  }

  return (
    <Portal mount={document.getElementById("floating")!}>
      <For each={floatingElements()}>
        {(element) => (
          <Presence>
            <Show when={element.show()}>
              <Floating {...element} mouseX={mouseX} mouseY={mouseY} />
            </Show>
          </Presence>
        )}
      </For>

      <Show when={anyVisible()}>
        <Keybind
          keybind={KeybindAction.CLOSE_FLOATING}
          onPressed={dismissFloatingElements}
        />
      </Show>
    </Portal>
  );
}

/**
 * Render a floating element
 */
function Floating(props: FloatingElement & { mouseX: number; mouseY: number }) {
  const [floating, setFloating] = createSignal<HTMLDivElement>();

  // Phone Back button closes an open context menu or profile card (shared layer
  // stack, see utils/backLayers.ts). Tooltips and autocomplete are not layers:
  // they follow the pointer or the text box and must not catch Back.
  useBackLayer(
    () => !!(props.show()?.contextMenu || props.show()?.userCard),
    props.hide,
  );

  /**
   * Figure out placement of the floating element
   */
  const placement = () => {
    const current = props.show();
    if (!current) return;

    if (current.tooltip) {
      return current.tooltip.placement;
    } else if (current.userCard) {
      return "right-start";
    } else if (current.contextMenu) {
      return "right-start";
    } else if (current.autoComplete) {
      return "top-start";
    }
  };

  /**
   * Determine element to provide
   */
  const element = () => {
    const current = props.show();

    if (current?.contextMenu) {
      return {
        /**
         * Determine client rectangle for virtual element
         */
        getBoundingClientRect() {
          return {
            width: 0,
            height: 0,
            x: props.mouseX,
            y: props.mouseY,
            left: props.mouseX,
            right: props.mouseX,
            top: props.mouseY,
            bottom: props.mouseY,
          };
        },
      };
    } else {
      return props.element;
    }
  };

  const position = useFloating(element, floating, {
    placement: placement(),
    // crossAxis: for a "right-start" card or menu, shift() alone only moves
    // it vertically, so on a phone it hung off the right edge of the screen.
    middleware: [offset(5), flip(), shift({ crossAxis: true, padding: 8 })],
    whileElementsMounted:
      props.show()?.tooltip || props.show()?.autoComplete
        ? autoUpdate
        : // Menus and cards: re-place only when their own size changes. A
          // person's menu can open as one "Loading" row and grow once their
          // membership arrives; placed once at the small size, the grown menu
          // ran off the bottom of a phone and Kick/Ban could not be reached.
          // Scroll/resize tracking stays off, as before.
          (reference, floatingEl, update) =>
            autoUpdate(reference, floatingEl, update, {
              ancestorScroll: false,
              ancestorResize: false,
              elementResize: true,
              layoutShift: false,
            }),
  });

  /**
   * Dismiss floating element when clicking elsewhere
   */
  function onMouseDown(e: Event) {
    const currentlyShown = props.show();
    if (!currentlyShown?.contextMenu && !currentlyShown?.userCard) return;

    // A press INSIDE the floating element is not "clicking elsewhere".
    // Without this, pressing a button on the profile card closed the card on
    // mousedown, before the button's own press completed - the button was
    // gone, nothing happened, and the tap landed on whatever was behind it.
    // The card used to hide this by preventDefault-ing every pointerdown,
    // which in turn broke its buttons (nac-web#207).
    if (e.target instanceof Node && floating()?.contains(e.target)) return;

    // Same for a menu opened FROM the card (its "..." button): choosing an
    // item there must not tear down the card, which would unmount the button
    // that owns the menu before the item's click lands.
    if (
      currentlyShown.userCard &&
      e.target instanceof Node &&
      document.getElementById("floating")?.contains(e.target)
    )
      return;

    // A touch gesture that just opened this menu produces a synthesised
    // mousedown/click pair when the finger lifts. Do not consume the flag
    // here - the click below is the one that clears it.
    if (isDocumentClickSuppressed()) return;

    props.hide();
  }

  if (props.config().contextMenu || props.config().userCard) {
    onMount(() => document.addEventListener("mousedown", onMouseDown));
    onCleanup(() => document.removeEventListener("mousedown", onMouseDown));
  }

  /**
   * Always dismiss context menu on click
   */
  function onClick() {
    const currentlyShown = props.show();
    if (!currentlyShown?.contextMenu) return;

    // THE BUG THIS GUARD FIXES, measured on a handset 2026-09-03. This listener
    // dismisses on ANY document click and cannot tell the click that ENDED the
    // gesture which opened the menu from a genuine click elsewhere.
    //
    // On desktop it never mattered: a right-click fires `contextmenu` and no
    // click follows. On touch, a long-press opens the menu at 500ms, the finger
    // lifts, the browser synthesises a click, and this closed the menu again
    // within the same gesture. A MutationObserver on #floating recorded
    // `add:ReplyMark as unreadCopy text...` immediately followed by `rm:`.
    //
    // That is why "long press does nothing" and "the 3 dots do nothing" on
    // mobile: the menu was opening correctly every time and dismissing itself.
    if (isDocumentClickSuppressed()) {
      consumeSuppressedDocumentClick();
      return;
    }

    props.hide();
  }

  if (props.config().contextMenu) {
    onMount(() => document.addEventListener("click", onClick));
    onCleanup(() => document.removeEventListener("click", onClick));
  }

  return (
    <Motion
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.1, easing: [0.87, 0, 0.13, 1] }}
    >
      <div
        ref={setFloating}
        style={{
          position: position.strategy,
          top: `${position.y ?? 0}px`,
          left: `${position.x ?? 0}px`,
          // Card at 600: above the full-screen phone overlays (members,
          // search, messages at 500) which now open people as this card, and
          // still under dialogs (998) and menus (999) - its own "..." menu
          // must land on top of it.
          "z-index": props.show()?.userCard ? "600" : "999",
        }}
      >
        <Switch>
          <Match when={props.show()?.tooltip}>
            <TooltipBase>
              {typeof props.show()!.tooltip!.content === "function"
                ? (props.show()!.tooltip!.content as (arg1: object) => void)({})
                : props.show()!.tooltip!.content}
            </TooltipBase>
          </Match>
          <Match when={props.show()?.userCard}>
            <UserCard
              user={props.show()!.userCard!.user}
              member={props.show()!.userCard!.member}
              onClose={props.hide}
            />
          </Match>
          <Match when={props.show()?.contextMenu}>
            {props.show()!.contextMenu!({})}
          </Match>
          <Match when={props.show()?.autoComplete}>
            <AutoComplete {...props.show()!.autoComplete!} />
          </Match>
        </Switch>
      </div>
    </Motion>
  );
}
