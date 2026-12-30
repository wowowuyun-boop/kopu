// 以前自带的 16 张图各缩成 8×8 的颜色。旧版新建 Bot 时会把其中一张当成上传的存起来：对得上的是默认头像，
// 换成小角色；对不上的是主人自己的图，不动。
const SIDE = 8
/** Same picture: under 0.1. Any two of the sixteen: over 18. */
const NEAR = 4
const OLD: readonly string[] = [
  '+M1h+M9m+M9p+M9o+M5j98xe98pZ9slZ+M5j+M9p+NFu+NZ++NR598xg98pa9spY+M1j+M9o+d+Z//TO//PN+dyQ98pZ9spZ98xg981k++q5//PN//PL++m19slY9cla98tb9Mpf8Nqa//PL//PK9duT9slY88hakpaCZoGWYX2WfZKgtLCS3rxg375irKJ1T2V9RVlwQ1ZtRFhvT2V8XXaOYn2VW3SLRVdtRlhuRlhuRlhuRlhtRVZsQlRoPU5h',
  '2e3R2+7S2+7T2+7T2u3S2e3Q1+zO1+vO2u3R2+7T3e/V3O7U2+7S2e3Q2OzP1+vOxOO/z+fI2+7T3O7T2u7S2e3Q0+rLxeK/ptWnpdSorNeuvN+5vuC6tdyyptWlpdSlcLiPc7mSdLqSeLyUh8SZk8udlsyejsaaT5t7W6WCa7OMbreObbaMZ7CJWqOBUZh6QY1zP4xyP4xyQ5B0RI90QYxzQYpyP4VtQYpxQotzQoxzQoxzQYtyQIhwPoRsOX1m',
  '0uv00+z01Oz01Oz00uz00ev0z+rzz+ry0uz01O301e311e312e704fH0z+rzz+rz0uz01Oz01e311Oz08PXz//321uvxz+ry0Orz0uz00+z00+z01ujt3+vszejxzunyjszjo9Xns93rqNfokc3jjszjpNXnr9jnaK7RdbnXbbPTXKXLWqTLbLLSdrjVaavLO36rP4WxSpK8SpK8QIWxPH+qRIavSoyyNnWhNnejNnekNnekNnaiNXSgM3CbLmqT',
  '/fTo/fTp/fTq/fTp/fTp/fTo/fPn/PLm+/Dl/fTq+/Hn/fXq+/Dm/fTo++/j/PPm34yY6bW44ZKe6ra54I2Z6LG03YSS5q2w4XKG33yM4niL4H2N4XOH3naH4GuA3HOE55Kb7Zuj6JWe7pyj55Oc7Zig5pCY6Zee6rC066Op6rG166Op6rC066Ko6K+z5J+l9cvN8svM9szO88vM9czN8MrK78fI47/A6dfQ7uPZ7drT7+PZ69jR6d7U4M7I2M7E',
  'UrKrWLSuWrWvWbWvVbOsTrCpSa6nSa2mVLOsW7avcL64ttzVz+bekMvESa6nSK2mVLKsabu07/Tt/ezH/ea1/vrxd8C5Sa2mULGqqdXO/PLd/MdW/MVR++S1wN/XSq2mS6+ou9zV+/Pl+sdc+8RP+OjGxeDYS6ylR62meL22+/nw+PHk9u3c8fPraravSqmjSq2mSa2mYrOso87GqtDJYLGqS6mjSKOdSqmiS6ukS6ulS6ukS6qjSaegR6KbQZqU',
  '/OvY/OzZ/Oza/Oza/OzZ/OvX/OrW++rV/OzY/Oza+NvJ9MSy9MGu+NfE/OvW++rV+d/M7ZqI6X9t64dq6oNl6HRg7JB8+N3I6oVy64lj9LRj9b1h9bte87BZ6YBX6IBs6Hxb9Lhb99KZ++jP++jO99CU87VU5Xta7ZpV9cd/5N7QaqS2aaO1497P8saA5phX7aZW9dKfoLy/R5OuSZSun7u+7c2c351T5JtW7MWJy87FUJWsUJOrxcm/4LuC0YxM',
  '+dW3+ta6+te7+te6+dW4+dS2+dKz+NKz+dW4+te7+ti9+te8+ta5+dS3+dO0+NKz+dW4+te7+dvA/e3U/ezS+di7+dO0+NKz+dS3+da5+ubN//Pa//Pa+uXJ+dKz99Kz87me8KuS8KyV9L6n++LI9t3B+dKz9M+x5Y1834Z74Ih86JF+7ZZ/7aSM7q+V35WEv2dzs2FvqlxspltrrGNtsWlvr2Vuq15rg01hhE5ihE5ihE5ig05hgUxffUlcdkRW',
  '89qk89yn89yo89yo89ul89qi8tif8dif89ul9Nyo9N2r5NWmrryVjayKqbaM8tie89ul89yoyMifcKGJaZ2Eg6eHlq2H8die89qj59WhbZ+GaZ2EnrSPbZ2BrLaL8def8tmgwcKVYZh/j62KZJl+X5V73s2Y79ae8tiewsGRb51/dqCBbZt+s7iM8Nae6tKc8Nef6tOcmq2GkaiDzcOS7tWe6tKc4sqW6dGb7NOd7dSd7dSd69Kc58+Z4MmV1r+N',
  'lMbkl8jlmcnmmMnmlcflksXkjsPjjsPilcflmsrmu9rqzuLry+DqtdbokMTjjsPilcflm8nk+fjy+fbv+fbv9/bwkcThjsPik8bk6/Hw+vbv+NaJ9tSG+/fw6fDujsLikMTkuNbm+vbu8c+A8M1++vbttdTkjsHgjcPjvNno5Ozr+fbt+PTs4+rqvNjmjL7cjsLhjsPiqM/l0OPq0OHoqM7ijL7ch7fUi73bjcDdjcDejcDejL7cirvZhrbSfq3J',
  '5uzo5+3p5+3q5+3p5u3p5uzo5evn5Orm5uzp5+3q6O7q5OHZ4+DY5uzo5evn5Ovm5uzp5+3p4dTK1JR105Bw3tHG5evn5Ovm5uzo28Ky0otq0olm0YZi0IRh2b2s4+rm4+Tc47mU4rmU4rmU4reS4baQ4bWP3+DY4uPa7cWd7MWer39jrn5h7MSc6sSd29zU4eHZ7MSd68Scm2hQm2lR6cOc5cCa1NTN2tvT58Gb58GbmmlSmGlR4byX27eTyMnB',
  'SmV+T2qCU2yEUWuDTGeARmJ7QF13QV13TGd/W3OIXnWLdoGAjIp2SGN9QV14QFx3S2Z/sraxuKiktJVzza5ogquvR2V8QF13SGN8sbSv2Kea1JVpzKxkfKWpXICPQV13Q195rrKt1qSW05Fky6pgYoaTdJ2jQl53P1t2q6+q1KCS0Y1eyahbSWh+i7m3Ql12OFJpbnuDgnN2gWlbfnhbOFJpWXmDOFBmLkVaL0ZbLkZbLkZbL0ZbLkVZLEJWJz1Q',
  '4eTk4uXl4+Xl4+Xl4uTk4ePj4OLi3+Hh4uTk4+XlsbW2fIGEd3yAqa2v4OLi3+Li4uTkrbGycXZ5u77AuLu9ZGpupamr3+Li4ePjdHl9uLu8pKuuoqmts7a4aW9y3uHh4OLibnN3srW2naSonKKmrrKzaG1x3N/f3+LioaSmXmNnq66vq62vXGJmn6Ok2dvb3uDg3eDgnaGjZWpuZmtvnaCi19nZ0dPT2Nra2t3d293d2dvb19ra1tjYz9HRxsjI',
  '1WF41mZ812l+7L6467u21F510llw0llx1WN512l/2G6D7cC67Ly31GB301px0lhw1WN512h+12yB7Lyz67mw1F9201lx0llw7bu27r247Lqx87xv87ts67as7bey67ey57aw57iy5LOp8blp8Lhm4rCl5rWv47Su0ldv0llw0lpx46+l466k0lhw0FpxzFpw0Vpx0llx0lhw6bax6bex0FpxzFpwxVZsy1lwzlpxzlpx5bSu47OtyVhuw1Vruk9k',
  'pdLrqNTsqtXsqdTsp9PspNLrodDqoM/qptPsqtXtrdbtq9XtvNLKyNGvpdDjoM/qptPsqdTsyePw8/f3++/N+dJo1M2SoM/qpNLrxeDv+/v5//36//35/ffm5eXOoM/ptNjr//35//35//35//35//35/vz5qNDmpdDn8PTz//35//35//35//354ertncjhoM/pncvlm8jhm8jhm8jhm8bfm8fgmMPbncnin8zln8zmn8zlnsrjm8fglsHZjrjP',
  '6t3D697F697G697G6t3E6tzC6dvA6NrA5dnB4dW/59zF4dbA5trC39O75Ne93dC3npqTnZmTo5+Zn5yVnpqUmJSOl5OMko6HalhbzLetcF9hzbiua1pdyrWqYk9Tx7KotlFbt1ReuFZgt1Vft1NdtE5ZtE1YslBatk5Yt09at1Bbt1Bbt05Ztk5ZtlBbslBbtlBbtk9atk5Ztk5ZtlBbtVFbslBbrE1XsVBatFFbtFFbtFFbs1Bbr09ZqkxWokdQ',
  '2Ony2ery2ury2ury2eny1+nx1ujx1efw2Ony2ury2+vz2+vz2ery2Ony1ujx1efw2Ony2ury2uvz2ury2+nw2unw1ujx1efw2Ony2Onxs8nX1+jw3eXn1N3g1efw1efv1ujxwdXhl7HFqcHRZ4qkYYagscnX0+Xt0uXumbTHkq7Dc5StYIWhYIWhcZOry93mssjXka3Ciaa8YYahYYahYoahYYSek6y8kaq+kKu/cpKqYoagYYWeX4KcXH6XWnuS'
]

const old = OLD.map((text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0)))

/** Mean color of each of the 8 × 8 parts of a square of RGBA pixels. */
export function partsOf(pixels: Uint8ClampedArray, side: number): number[] {
  const step = side / SIDE
  return Array.from({ length: SIDE * SIDE * 3 }, (_, index) => {
    const part = Math.floor(index / 3)
    const [left, top] = [(part % SIDE) * step, Math.floor(part / SIDE) * step]
    let sum = 0
    for (let y = top; y < top + step; y += 1) {
      for (let x = left; x < left + step; x += 1) {
        sum += pixels[(y * side + x) * 4 + (index % 3)]!
      }
    }
    return sum / (step * step)
  })
}

export const isOldPicture = (parts: readonly number[]): boolean =>
  old.some((one) => one.reduce((sum, value, index) => sum + Math.abs(value - parts[index]!), 0) / one.length < NEAR)

const known = new Map<string, Promise<boolean>>()
/** Whether the picture at `src` is one Luma used to come with. */
export function wasOldPicture(src: string): Promise<boolean> {
  const asked = known.get(src)
  if (asked) {
    return asked
  }
  const reading = (async () => {
    const image = await createImageBitmap(await (await fetch(src)).blob())
    const canvas = new OffscreenCanvas(256, 256)
    const context = canvas.getContext('2d')
    if (!context) {
      return false
    }
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, 256, 256)
    image.close()
    return isOldPicture(partsOf(context.getImageData(0, 0, 256, 256).data, 256))
  })()
  known.set(src, reading)
  reading.catch(() => known.delete(src))
  return reading
}
