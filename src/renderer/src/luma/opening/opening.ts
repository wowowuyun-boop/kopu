// 开场窗口里的全部：收下桌面画面，放动画，按键或点击就走；放完，光球变成的那张卡正好盖着真窗口，整层淡掉就只剩真窗口。
// 桌面画面只进显卡，进去以后这里的那份立刻清掉；没有任何保存、上传、打印。
import '../theme.css'
import './opening.css'
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { OpeningSaid, OpeningStage, OpeningTarget } from '../../../../shared/luma/opening'
import { mount, options } from '../first-run/shared-avatar'
import { FirstRunFrame, Hello } from '../first-run/FirstRunFrame'
import { botSink, botSize, sceneHeight } from '../first-run/layout'
import { FROG } from '../first-run/look'
import { Film } from './film.js'

export type OpeningBridge = {
  onStage: (listener: (stage: OpeningStage) => void) => void
  onStart: (listener: () => void) => void
  onTarget: (listener: (target: OpeningTarget) => void) => void
  onLeave: (listener: () => void) => void
  say: (what: OpeningSaid) => void
}
declare global {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- a global has to be merged into the interface.
  interface Window {
    lumaOpening: OpeningBridge
  }
}

/** Slower than this for one picture, on the least of them, is no animation. */
const TOO_SLOW_MS = 45
/** The real window has been shown under this one; Windows needs a moment to have it on the screen. */
const SETTLE_MS = 140

const bridge = window.lumaOpening
const element = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string, parent: Element): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag)
  made.className = name
  parent.append(made)
  return made
}

let gone = false
function leave(ms: number): void {
  if (gone) {
    return
  }
  gone = true
  document.body.style.transition = `opacity ${ms}ms ease-out`
  document.body.style.opacity = '0'
  setTimeout(() => bridge.say('gone'), ms + 20)
}

/** From the order Windows gives the bytes in to the one a page draws, in place. */
function pictureOf({ pixels, pixelWidth, pixelHeight }: OpeningStage): ImageData {
  for (let i = 0; i < pixels.length; i += 4) {
    const blue = pixels[i]!
    pixels[i] = pixels[i + 2]!
    pixels[i + 2] = blue
    pixels[i + 3] = 255
  }
  const picture = new ImageData(pixelWidth, pixelHeight)
  picture.data.set(pixels.subarray(0, picture.data.length))
  pixels.fill(0)
  return picture
}

/** A key or a click, but not the one that started the program, which may still be down. */
function onPress(started: () => number, then: () => void): void {
  const press = (event: Event): void => {
    event.preventDefault()
    if (!gone && started() && performance.now() - started() > 250 && !(event instanceof KeyboardEvent && event.repeat)) {
      then()
    }
  }
  addEventListener('keydown', press, true)
  addEventListener('pointerdown', press, true)
  addEventListener('contextmenu', (event) => event.preventDefault())
}

async function open(stage: OpeningStage): Promise<void> {
  if (stage.side) {
    playSide(stage)
    return
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    bridge.say('weak')
    return
  }
  document.documentElement.classList.toggle('dark', stage.dark)
  const { card } = stage
  const [width, height] = [innerWidth, innerHeight]
  const size = botSize('hello', card.height)
  const scene = sceneHeight('hello', card.height)
  const place = {
    win: { x: card.x + card.width / 2, y: card.y + card.height / 2, w: card.width, h: card.height, r: stage.radius },
    seat: { x: card.x + card.width / 2, y: card.y + scene },
    bot: size
  }

  const back = element('canvas', 'op-back', document.body)
  const shell = element('div', 'op-card', document.body)
  const inner = element('div', 'op-inner', element('div', 'op-clip', shell))
  const light = element('div', 'op-light', shell)
  const perch = element('div', 'op-perch', document.body)
  const seat = element('div', 'op-bot', perch)
  const front = element('canvas', 'op-front', document.body)
  inner.style.width = `${card.width}px`
  inner.style.height = `${card.height}px`
  // The very page that waits in the window behind, so that nothing changes when this one goes.
  // oxlint-disable-next-line react/no-children-prop -- no JSX in the file the page names.
  flushSync(() => createRoot(inner).render(createElement(FirstRunFrame, { page: 'hello', scene, children: createElement(Hello) })))
  const play = { size, dark: stage.dark }
  const canvas = element('canvas', '', seat)
  const bot = mount(canvas, FROG, { ...play, paused: true })

  const picture = pictureOf(stage)
  let started = 0
  let last = 0
  const film = Film.create(back, front, {
    place: () => place,
    onLevel: (zoom) => {
      // Past 2560 nobody sees more, and the graphics card has far more to do.
      const k = Math.min(zoom, 2560 / picture.width)
      front.width = Math.round(picture.width * k)
      front.height = Math.round(picture.height * k)
    },
    onFrame: ({ shell: s, bot: b, front: shown }) => {
      const now = performance.now()
      if (started && now - last > 400) {
        last = now
        bridge.say('beat')
      }
      shell.style.cssText = `left:${s.x - s.w / 2}px;top:${s.y - s.h / 2}px;width:${s.w}px;height:${s.h}px;border-radius:${s.r}px;opacity:${s.on};visibility:${s.on > 0 ? 'visible' : 'hidden'}`
      light.style.opacity = String(s.light)
      inner.style.opacity = String(s.text)
      seat.style.transform = `translate(${b.x - size / 2}px,${b.y + botSink(size) - size}px) scale(${b.scale * b.sx},${b.scale * b.sy})`
      seat.style.opacity = String(b.on)
      perch.style.height = b.clip ? `${b.y}px` : '100%'
      front.style.opacity = String(shown)
    },
    // It stands in the window now and the page behind may come.
    onEnd: () => bridge.say('up'),
    // The Bot rests until it is nearly its turn. For a sound of its own, this is where every beat of the film is told.
    onBeat: (beat) => beat === 'window' && bot.update(options(FROG, play))
  })
  if (!film) {
    bridge.say('weak')
    return
  }
  back.width = picture.width
  back.height = picture.height
  film.setDesktop(picture, stage.floor < height ? (height - stage.floor) / height : 0)
  picture.data.fill(0)
  await Promise.race([
    Promise.all(['600 23px "Microsoft YaHei UI"', '400 15px "Microsoft YaHei UI"'].map((font) => document.fonts.load(font, '欢迎使用 Kopu开始共三步'))),
    new Promise((resolve) => setTimeout(resolve, 900))
  ]).catch(() => {})
  if (film.warm() > TOO_SLOW_MS || film.lost() || width === 0) {
    bridge.say('weak')
    return
  }

  onPress(() => started, () => {
    bridge.say('skip')
    leave(150)
  })
  bridge.onTarget(() => setTimeout(() => leave(180), SETTLE_MS))
  bridge.onLeave(() => leave(150))
  bridge.onStart(() => {
    started = performance.now()
    film.play()
    const watch = setInterval(() => {
      // Between the last frame and the window behind, this alone says that it still goes.
      if (film.stats().t >= Film.T.end) {
        bridge.say('beat')
      }
      // The least of them still sticks: the window itself is better.
      const { level, frame } = film.stats()
      if (gone || film.lost() || (level === 4 && frame > 0.06)) {
        clearInterval(watch)
        if (!gone) {
          film.stop()
          bridge.say('weak')
          leave(150)
        }
      }
    }, 400)
  })
  bridge.say('ready')
}

/** Another screen darkens with the first and lights up again; nothing climbs up there. */
function playSide(stage: OpeningStage): void {
  const canvas = element('canvas', '', document.body)
  canvas.width = stage.pixelWidth
  canvas.height = stage.pixelHeight
  canvas.getContext('2d')!.putImageData(pictureOf(stage), 0, 0)
  const dark = element('div', 'op-dark', document.body)
  let started = 0
  onPress(() => started, () => bridge.say('skip'))
  bridge.onLeave(() => leave(150))
  bridge.onStart(() => {
    started = performance.now()
    dark.style.transition = 'opacity .75s ease-in-out'
    dark.style.opacity = '0.45'
    setTimeout(() => {
      dark.style.opacity = '0'
      setTimeout(() => leave(200), 800)
    }, Film.T.window * 1000)
  })
  bridge.say('ready')
}

bridge.onStage((stage) => {
  open(stage).catch(() => bridge.say('broken'))
})
