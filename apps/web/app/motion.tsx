"use client";

import { useLayoutEffect } from "react";
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

const motion = "(prefers-reduced-motion: no-preference)";
const ease = "power3.out";

function entering(trigger: Element) {
  return gsap.timeline({
    defaults: { ease },
    scrollTrigger: { trigger, start: "top 92%", once: true },
  });
}

function runMachine(machine: Element) {
  const part = gsap.utils.selector(machine);
  const print = machine.classList.contains("printer");
  const timeline = entering(machine.parentElement!);
  const trails = part(".left-trail, .right-trail");
  // Only substitute the clipped layers while the apparatus is moving.
  timeline
    .set(machine, { "--still": 0, "--layers": 1 })
    .fromTo(
      trails,
      {
        maskImage: "linear-gradient(black, black)",
        maskRepeat: "no-repeat",
        maskPosition: (i: number) =>
          i === Number(print) ? "left center" : "right center",
        maskSize: print ? "62% 100%" : "0% 100%",
      },
      {
        maskSize: print ? "100% 100%" : "31% 100%",
        ease: "steps(8)",
        duration: 0.48,
        stagger: 0.06,
      },
      print ? 0.3 : 0,
    )
    .from(
      part(".moving-part"),
      print
        ? {
            scaleY: 0.12,
            transformOrigin: "50% 49%",
            ease: "steps(7)",
            duration: 0.4,
          }
        : { yPercent: -7, ease: "power3.in", duration: 0.22 },
      print ? 0.16 : 0.38,
    )
    .set(machine, { "--still": 1, "--layers": 0 });
  if (!print)
    timeline.from(
      ".protected",
      { clipPath: "inset(0 100% 0 0)", duration: 0.2 },
      "-=0.04",
    );
}

function tiltPass() {
  const pass = document.querySelector<HTMLElement>(".pass");
  if (!pass) return;
  const ticket = pass.querySelector(".ticket")!;
  const config = { duration: 0.26, ease };
  const x = gsap.quickTo(ticket, "rotationX", config);
  const y = gsap.quickTo(ticket, "rotationY", config);
  const shine = gsap.quickTo(pass, "--glint", config);
  gsap.set(pass, { "--glint": "0%" });
  function move(event: PointerEvent) {
    if (event.pointerType !== "mouse") return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const u = (event.clientX - box.left) / box.width;
    const v = (event.clientY - box.top) / box.height;
    x(5 - v * 10);
    y(u * 10 - 5);
    shine(25 + 50 * u);
  }
  function reset() {
    x(0);
    y(0);
    shine(0);
  }
  pass.addEventListener("pointermove", move);
  pass.addEventListener("pointerleave", reset);
  pass.addEventListener("pointercancel", reset);
  return () => {
    pass.removeEventListener("pointermove", move);
    pass.removeEventListener("pointerleave", reset);
    pass.removeEventListener("pointercancel", reset);
  };
}

function composeLanding() {
  gsap.from("#escrow", {
    "--curtain": 1,
    ease: "none",
    scrollTrigger: {
      trigger: "#escrow",
      start: "top bottom",
      end: "top 76%",
      scrub: true,
      once: true,
    },
  });
  for (const title of document.querySelectorAll(".landing main :is(h1,h2)")) {
    entering(title).fromTo(
      title.children,
      {
        clipPath: "inset(0% -10% 100% -10%)",
        y: 12,
      },
      {
        clipPath: "inset(-20% -10% -22% -10%)",
        y: 0,
        clearProps: "clipPath,transform",
        duration: 0.52,
        stagger: 0.075,
      },
    );
  }
  for (const frame of document.querySelectorAll(".landing .frame")) {
    entering(frame)
      .from(frame, { "--marks": 0, ease: "steps(1)", duration: 0.08 })
      .from(frame, { "--edge": "0%", duration: 0.42 }, 0.08);
  }
  for (const machine of document.querySelectorAll(".machine"))
    runMachine(machine);
  for (const bar of document.querySelectorAll(".allocation")) {
    entering(bar).from(bar, {
      clipPath: "inset(0 100% 0 0)",
      duration: 0.4,
      delay: bar.closest(".hero") ? 0.75 : 0.1,
    });
  }
  for (const list of document.querySelectorAll(".features,.milestones")) {
    entering(list)
      .from(list.children, { "--draw": "0%", duration: 0.38, stagger: 0.085 })
      .from(
        list.querySelectorAll(".hn,.state"),
        {
          clipPath: "inset(0 100% 0 0)",
          ease: "steps(3)",
          duration: 0.18,
          stagger: 0.085,
        },
        0.12,
      );
  }
  entering(document.querySelector(".checkout article")!).from(
    ".checkout article",
    { y: 24, rotation: -2, duration: 0.48 },
  );
  entering(document.querySelector(".phone")!).from(".phone", {
    y: 54,
    duration: 0.56,
    delay: 0.14,
  });
}

export function Motion() {
  useLayoutEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const media = gsap.matchMedia();
    media.add(motion, () => {
      const scroll = new Lenis({
        anchors: true,
        lerp: 0.115,
        syncTouch: false,
      });
      const tick = (seconds: number) => scroll.raf(seconds * 1000);
      scroll.on("scroll", ScrollTrigger.update);
      gsap.ticker.add(tick);
      composeLanding();
      return () => {
        gsap.ticker.remove(tick);
        scroll.destroy();
      };
    });
    media.add(motion + " and (hover: hover) and (pointer: fine)", tiltPass);
    return () => media.revert();
  }, []);
  return null;
}
