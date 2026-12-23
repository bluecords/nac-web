import {
  type Accessor,
  type JSX,
  createEffect,
  createSignal,
  on,
  onCleanup,
} from "solid-js";

type Props = JSX.Directives["floating"] & object;

export type FloatingElement = {
  config: () => Props;
  element: HTMLElement;
  hide: () => void;
  show: Accessor<Props | undefined>;
};

const [floatingElements, setFloatingElements] = createSignal<FloatingElement[]>(
  [],
);

export { floatingElements };

/**
 * Set when a menu is opened by a TOUCH gesture, so the click the browser
 * synthesises when the finger lifts does not immediately dismiss the menu that
 * gesture just opened.
 *
 * Why this is shared rather than local: FloatingManager registers a document
 * listener whose comment reads "Always dismiss context menu on click", and it
 * cannot tell the opening gesture's own trailing click from a genuine click
 * elsewhere. On desktop that never mattered - a right-click fires `contextmenu`
 * with no click after it. On touch, a long-press opens the menu at 500ms and
 * the lift then closes it, so the menu appeared and vanished in the same
 * gesture. Measured on a handset 2026-09-03: a MutationObserver on #floating
 * recorded `add:ReplyMark as unreadCopy text...` immediately followed by `rm:`.
 */
let suppressedDocumentClick = false;

/**
 * Touches already claimed by a menu. The mobile channel list nests FOUR menu
 * directives inside each other (the channel row, its category, the list, the
 * whole sidebar), and a touch bubbles through all of them, so each started its
 * own 500 ms long-press and each opened its own menu. A desktop right-click
 * never had this because onContextMenu stops propagation, so only the
 * innermost menu opened. On a phone the OUTERMOST one could win: Ryan Ash
 * long-pressed a channel name and got the sidebar's "Create Channel / Create
 * Category" menu instead of the channel's own (2026-10-10). Bubbling runs
 * innermost first, so whoever sees a touch first claims it and the ancestors
 * skip it - the same "nearest menu wins" rule as desktop.
 */
const claimedTouches = new WeakSet<Event>();

// The suppression covers ONE trailing click from the opening gesture. Android
// often never delivers that click after a long-press, so the flag used to
// linger and swallow the member's NEXT real tap - tapping "Create Invite" in
// a channel's long-press menu opened the dialog but left the menu stuck on
// top of it. The trailing click never comes with a pointerdown of its own,
// so any new pointerdown means a new gesture: drop the stale suppression.
// Capture phase, so it runs before the opener's own handler re-arms it.
document.addEventListener(
  "pointerdown",
  () => {
    suppressedDocumentClick = false;
  },
  true,
);

/**
 * Whether the next document mousedown/click belongs to the gesture that just
 * opened a menu. Reading does not clear it; `consumeSuppressedDocumentClick`
 * does, so `mousedown` can check and the following `click` can clear.
 */
export function isDocumentClickSuppressed() {
  return suppressedDocumentClick;
}

/**
 * Clear the suppression, having handled the click it was covering.
 */
export function consumeSuppressedDocumentClick() {
  suppressedDocumentClick = false;
}

/**
 * Register a new floating element
 * @param element element
 */
export function registerFloatingElement(element: FloatingElement) {
  setFloatingElements((elements) => [...elements, element]);
}

/**
 * Un register floating element
 * @param element DOM Element
 */
export function unregisterFloatingElement(element: HTMLElement) {
  setFloatingElements((elements) =>
    elements.filter((entry) => entry.element !== element),
  );
}

/**
 * Add floating elements
 * @param element Element
 * @param accessor Parameters
 */
export function floating(element: HTMLElement, accessor: Accessor<Props>) {
  const config = accessor();
  if (!config) return;

  const [show, setShow] = createSignal<Props | undefined>();
  // DEBUG: createEffect(() => console.info("show:", show()));

  registerFloatingElement({
    config: accessor,
    element,
    show,
    /**
     * Hide the element
     */
    hide() {
      setShow(undefined);
    },
  });

  // Set when a touch long-press opens a menu, so the click that arrives when
  // the finger lifts does not immediately toggle it shut. Declared out here
  // because the long-press handlers and onContextMenu live in different
  // scopes below.
  let suppressNextClick = false;

  // When the last TOUCH began on this element. A touch long-press is reported
  // twice: by our own 500 ms timer below AND by the browser's native
  // `contextmenu` event, which Android Chrome fires at about the same moment.
  // Both used to TOGGLE the menu, so whichever came second closed what the
  // first had just opened - the menu appeared and vanished. Which one arrives
  // first differs by phone and Chrome build, which is why it worked on some
  // handsets and not others (reported 2026-10-10 by Ryan Ash: long-press on a
  // channel name, menu flashes and disappears). Both paths now only ever OPEN
  // during a touch gesture; the second one is a no-op.
  let lastTouchDownAt = 0;
  const TOUCH_GESTURE_MS = 1500;

  // Set when a touch hold opened the user card (longPressCard), so the click
  // that arrives as the finger lifts is not read as a second tap that closes
  // it. Cleared by that click, or by the next touch.
  let cardOpenedByHold = false;

  /**
   * Trigger a floating element
   */
  function trigger(target: keyof Props, desiredState?: boolean) {
    const current = show();
    const config = accessor();

    if (target === "userCard" && config.userCard) {
      // One person on screen at a time. On a phone the tap that opens a
      // card is not a press "elsewhere" to FloatingManager (its lift is
      // suppressed), so a second person's card used to stack on the first.
      if (!current?.userCard) {
        for (const other of floatingElements()) {
          if (other.element !== element && other.show()) other.hide();
        }
      }
      if (current?.userCard) {
        // desiredState === true means "make sure it is open", never "toggle":
        // a touch long-press is reported twice (our timer and the browser's
        // own contextmenu), and the second must not close the card.
        if (desiredState !== true) setShow(undefined);
      } else if (!current) {
        setShow({ userCard: config.userCard });
      } else {
        setShow(undefined);
        setShow({ userCard: config.userCard });
      }
    }

    if (target === "tooltip" && config.tooltip) {
      if (current?.tooltip) {
        if (desiredState !== true) {
          setShow(undefined);
        }
      } else if (!current) {
        if (desiredState !== false) {
          setShow({ tooltip: config.tooltip });
        }
      }
    }

    if (target === "contextMenu" && config.contextMenu) {
      // One menu at a time. A touch long-press never produces the tap that
      // FloatingManager uses to dismiss an open menu, so long-pressing a second
      // channel left the first menu up and they piled on top of each other
      // (screenshot from Bunjie, 2026-10-10, three channel menus stacked).
      // Opening a menu closes every OTHER OPEN MENU first - and only menus.
      // The first version closed every floating element, which included the
      // profile card: its own "..." button is a menu, so opening it closed the
      // card it lives in and the admin menu vanished with it ("the card just
      // closes", reported 2026-10-10). User cards and tooltips are not menus.
      // The open-only case (desiredState === true) is the same menu being
      // re-asked for, so it must not close itself.
      if (!current?.contextMenu) {
        for (const other of floatingElements()) {
          if (other.element !== element && other.show()?.contextMenu) {
            other.hide();
          }
        }
      }
      if (current?.contextMenu) {
        // desiredState === true means "make sure it is open", never "toggle".
        if (desiredState !== true) setShow(undefined);
      } else if (!current) {
        setShow({ contextMenu: config.contextMenu });
      } else {
        setShow(undefined);
        setShow({ contextMenu: config.contextMenu });
      }
    }
  }

  /**
   * Open the user card from a touch (a tap or a hold) on an element marked
   * `longPressCard`, and swallow the one click the browser sends when the
   * finger lifts.
   *
   * Two reasons that click must never be acted on:
   * - It lands on whatever is under the finger NOW. A held card opens under
   *   the finger, so the click hit the card's banner and opened the full
   *   profile instead (measured 2026-12-01).
   * - On a phone, touching a message makes room for its toolbar by pushing the
   *   message down 48px (Container.tsx, the `touch` variant). The finger then
   *   lifts over a different element, so the click went to the message row
   *   and the name's own click handler never ran - tapping a name on a phone
   *   had never opened the card. Touch pointers stay captured to the element
   *   they started on, so the decision is made on pointerup instead.
   *
   * @param openOnly true for a hold (never closes), false for a tap (toggles)
   */
  function openCardFromTouch(openOnly: boolean) {
    cardOpenedByHold = true;
    trigger("userCard", openOnly ? true : undefined);
    const swallowLiftClick = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      document.removeEventListener("click", swallowLiftClick, true);
      cardOpenedByHold = false;
    };
    document.addEventListener("click", swallowLiftClick, true);
    // Android sometimes sends no click after a hold: the next touch must not
    // be swallowed.
    document.addEventListener(
      "pointerdown",
      () => document.removeEventListener("click", swallowLiftClick, true),
      { capture: true, once: true },
    );
    // FloatingManager closes cards on a mousedown outside them; the lift's
    // mousedown is part of this gesture, not a press elsewhere.
    suppressedDocumentClick = true;
  }
  /**
   * Handle click events
   */
  function onClick() {
    // The click the browser sends when the finger lifts after a hold that
    // already opened this card must not toggle it shut again.
    if (cardOpenedByHold) {
      cardOpenedByHold = false;
      return;
    }
    // TODO: handle shift+click for mention
    trigger("userCard");
  }

  /**
   * Handle context menu click
   */
  function onContextMenu(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    // A touch long-press has already opened this menu, and lifting the finger
    // now delivers the click that would toggle it straight back shut. Swallow
    // exactly one click.
    //
    // Only bites when contextMenuHandler is "click" (the profile ... button,
    // the forum menus), because then BOTH paths call trigger(): the 500ms
    // long-press timer opens it, then the synthesised click closes it. On
    // desktop there is no long-press, which is why this reproduced on a
    // handset and not in a browser.
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }

    const fromTouch =
      event.type === "contextmenu" &&
      Date.now() - lastTouchDownAt < TOUCH_GESTURE_MS;

    // A person on a phone has one surface: the card. The browser's own
    // long-press contextmenu therefore opens (never toggles) the card too.
    if (fromTouch && accessor().longPressCard && accessor().userCard) {
      trigger("userCard", true);
      return;
    }

    // Only the native `contextmenu` event can duplicate the long-press timer;
    // a "click"-handled button keeps its normal toggle.
    trigger(
      "contextMenu",
      event.type === "contextmenu" &&
        Date.now() - lastTouchDownAt < TOUCH_GESTURE_MS,
    );
  }

  /**
   * Handle mouse entering
   */
  function onMouseEnter() {
    trigger("tooltip", true);
  }

  /**
   * Handle mouse leaving
   */
  function onMouseLeave() {
    trigger("tooltip", false);
  }

  createEffect(
    on(
      () => accessor().userCard,
      (userCard) => {
        if (userCard) {
          element.style.cursor = "pointer";
          element.style.userSelect = "none";
          element.addEventListener("click", onClick);

          onCleanup(() => element.removeEventListener("click", onClick));
        }
      },
    ),
  );

  createEffect(
    on(
      () => accessor().tooltip,
      (tooltip) => {
        if (tooltip) {
          element.ariaLabel =
            typeof tooltip.content === "string"
              ? tooltip.content
              : tooltip!.aria!;

          if (navigator.maxTouchPoints === 0) {
            element.addEventListener("mouseenter", onMouseEnter);
            element.addEventListener("mouseleave", onMouseLeave);

            onCleanup(() => {
              element.removeEventListener("mouseenter", onMouseEnter);
              element.removeEventListener("mouseleave", onMouseLeave);
            });
          } else {
            // Touch has no hover, so a tooltip (e.g. "who reacted") was
            // simply unreachable on mobile — this element's own tap usually
            // does something else (a reaction toggles on tap), so we can't
            // just show the tooltip on tap either. Long-press to peek,
            // release to dismiss, mirroring the contextMenu long-press
            // below. Reported by Bunjie 2026-09-11: "there's no way to see
            // who reacted to a comment."
            let longPressTimer: ReturnType<typeof setTimeout> | null = null;
            let startX = 0;
            let startY = 0;
            let peeking = false;

            function suppressOneClick(e: MouseEvent) {
              e.preventDefault();
              e.stopPropagation();
              e.stopImmediatePropagation();
              element.removeEventListener("click", suppressOneClick, true);
            }

            function onPointerDown(e: PointerEvent) {
              if (e.pointerType !== "touch") return;
              startX = e.clientX;
              startY = e.clientY;
              longPressTimer = setTimeout(() => {
                peeking = true;
                trigger("tooltip", true);
                if (navigator.vibrate) navigator.vibrate(30);
              }, 500);
            }

            function onPointerMove(e: PointerEvent) {
              if (e.pointerType !== "touch" || !longPressTimer) return;
              if (
                Math.abs(e.clientX - startX) > 8 ||
                Math.abs(e.clientY - startY) > 8
              ) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
              }
            }

            function onPointerUp(e: PointerEvent) {
              if (e.pointerType !== "touch") return;
              if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
              }
              if (peeking) {
                peeking = false;
                trigger("tooltip", false);
                // The finger lifting synthesises a click on this same
                // element next — without this it would immediately toggle
                // whatever tapping this element normally does (e.g. the
                // reaction just peeked at), right after releasing the peek.
                element.addEventListener("click", suppressOneClick, true);
              }
            }

            element.addEventListener("pointerdown", onPointerDown);
            element.addEventListener("pointermove", onPointerMove);
            element.addEventListener("pointerup", onPointerUp);
            element.addEventListener("pointercancel", onPointerUp);

            onCleanup(() => {
              element.removeEventListener("pointerdown", onPointerDown);
              element.removeEventListener("pointermove", onPointerMove);
              element.removeEventListener("pointerup", onPointerUp);
              element.removeEventListener("pointercancel", onPointerUp);
              element.removeEventListener("click", suppressOneClick, true);
              if (longPressTimer) clearTimeout(longPressTimer);
            });
          }
        }
      },
    ),
  );

  createEffect(
    on(
      () => accessor().contextMenu,
      (contextMenu) => {
        if (contextMenu) {
          element.addEventListener(
            accessor().contextMenuHandler ?? "contextmenu",
            onContextMenu,
          );

          // Long-press for touch devices (replaces right-click)
          let longPressTimer: ReturnType<typeof setTimeout> | null = null;
          let startX = 0;
          let startY = 0;
          let longPressFired = false;

          // The click the browser delivers when the finger lifts after a
          // long-press. Without this it lands on the element underneath, so a
          // long-press on a channel name opened the menu and then, on lift,
          // OPENED THE CHANNEL and closed the menu (seen frame by frame in a
          // screen recording from Ryan Ash's Pixel, 2026-10-10: menu up for
          // about a second, then the channel opens as the finger leaves). The
          // tooltip long-press above already swallows its trailing click the
          // same way. Capture phase, so the element's own handlers never see it.
          function swallowTrailingClick(e: MouseEvent) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            element.removeEventListener("click", swallowTrailingClick, true);
          }

          function onPointerDown(e: PointerEvent) {
            if (e.pointerType !== "touch") return;
            if (claimedTouches.has(e)) return;
            claimedTouches.add(e);
            // A new touch means any click we were waiting to swallow never came.
            element.removeEventListener("click", swallowTrailingClick, true);
            startX = e.clientX;
            startY = e.clientY;
            longPressFired = false;
            lastTouchDownAt = Date.now();
            // Every fresh touch starts clean. Without this, a long-press whose
            // click never arrives (finger dragged off, browser synthesised
            // nothing) would leave the flag set and swallow the NEXT genuine
            // tap - reintroducing the dead-button symptom this fixes.
            suppressNextClick = false;
            suppressedDocumentClick = false;
            cardOpenedByHold = false;
            longPressTimer = setTimeout(() => {
              longPressFired = true;
              // The click that follows this finger lift must not toggle the
              // menu we are about to open...
              suppressNextClick = true;
              // ...nor reach FloatingManager's "always dismiss on click"
              // document listener, which would close the menu we are opening.
              suppressedDocumentClick = true;
              if (accessor().longPressCard && accessor().userCard) {
                // Same card a tap opens; its "..." is the menu.
                openCardFromTouch(true);
              } else {
                trigger("contextMenu", true);
              }
              element.addEventListener("click", swallowTrailingClick, true);
              // Vibrate briefly if supported (haptic feedback)
              if (navigator.vibrate) navigator.vibrate(30);
            }, 500);
          }

          function onPointerMove(e: PointerEvent) {
            if (e.pointerType !== "touch" || !longPressTimer) return;
            // Cancel if finger moves more than 8px
            if (
              Math.abs(e.clientX - startX) > 8 ||
              Math.abs(e.clientY - startY) > 8
            ) {
              clearTimeout(longPressTimer);
              longPressTimer = null;
            }
          }

          function onPointerUp(e: PointerEvent) {
            if (e.pointerType !== "touch") return;
            if (longPressTimer) {
              clearTimeout(longPressTimer);
              longPressTimer = null;

              // A short tap. On a `contextMenuHandler: "click"` element we
              // have to open the menu HERE, because the click never comes.
              //
              // Why: these menus hang off IconButton, which is built on
              // @solid-aria/button's createButton. Solid-aria drives touch
              // through its own press abstraction and suppresses the
              // synthesised click, so the raw "click" listener this directive
              // registers fires on desktop and never fires on a handset.
              // Measured symptom (Bunjie, 2026-09-02): the profile "..." did
              // nothing on tap, while a long press opened it - the long press
              // works precisely because it bypasses click.
              //
              // Long-press behaviour is unchanged, and elements using the
              // default "contextmenu" handler still open ONLY on long press:
              // a tap must not open those.
              // A short tap on a person (name, avatar, mention, member row):
              // open their card here, from the touch itself. See
              // openCardFromTouch for why the click cannot be trusted.
              if (
                e.type === "pointerup" &&
                // a hold already opened it; lifting is not a second tap
                !longPressFired &&
                accessor().longPressCard &&
                accessor().userCard
              ) {
                openCardFromTouch(false);
                return;
              }

              if (
                e.type === "pointerup" &&
                accessor().contextMenuHandler === "click"
              ) {
                suppressNextClick = true;
                // Same reason as the long-press above: the synthesised click
                // that follows this lift would otherwise reach
                // FloatingManager and dismiss the menu we just opened.
                suppressedDocumentClick = true;
                trigger("contextMenu");
              }
            }
          }

          function onTouchContextMenu(e: Event) {
            // Suppress browser context menu if our long-press already fired
            if (longPressFired) {
              e.preventDefault();
              longPressFired = false;
            }
          }

          element.addEventListener("pointerdown", onPointerDown);
          element.addEventListener("pointermove", onPointerMove);
          element.addEventListener("pointerup", onPointerUp);
          element.addEventListener("pointercancel", onPointerUp);
          element.addEventListener("contextmenu", onTouchContextMenu);

          onCleanup(() => {
            element.removeEventListener(
              config.contextMenuHandler ?? "contextmenu",
              onContextMenu,
            );
            element.removeEventListener("pointerdown", onPointerDown);
            element.removeEventListener("pointermove", onPointerMove);
            element.removeEventListener("pointerup", onPointerUp);
            element.removeEventListener("pointercancel", onPointerUp);
            element.removeEventListener("contextmenu", onTouchContextMenu);
            element.removeEventListener("click", swallowTrailingClick, true);
            if (longPressTimer) clearTimeout(longPressTimer);
          });
        }
      },
    ),
  );

  onCleanup(() => unregisterFloatingElement(element));
}
