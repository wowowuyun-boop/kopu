const icon = (d: string) => (): React.JSX.Element => (
  <svg className="i" viewBox="0 0 24 24" aria-hidden>
    <path d={d} />
  </svg>
)
export const Back = icon('M14.500 6L8.500 12l6 6')
export const Check = icon('M5 12.500l4.500 4.500L19 7')
export const Out = icon('M14 5h5v5M19 5l-8 8M10 6H6a1 1 0 00-1 1v11a1 1 0 001 1h11a1 1 0 001-1v-4')
export const Dice = icon('M4 12a8 8 0 0113.700-5.600L20 8.500M20 4v4.500h-4.500M20 12a8 8 0 01-13.700 5.600L4 15.500M4 20v-4.500h4.500')
export const Eye = icon('M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9a3 3 0 100 6 3 3 0 000-6z')
export const Shut = icon('M3 10c2.500 3 5.500 4.500 9 4.500s6.500-1.500 9-4.500M6 13.500L4.500 16M12 14.500V18M18 13.500l1.500 2.500')
