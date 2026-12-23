/** A number whose digits roll to their next value, like a counter. Read out as one number. */
export function RollingNumber({ value, className = "" }: { value: string; className?: string }) {
  const characters = [...value];
  return (
    <span className={`roll ${className}`}>
      <span className="lifeos-visually-hidden">{value}</span>
      <span aria-hidden="true">
        {characters.map((character, index) => {
          // Counted from the right, so the ones stay the ones when a digit is added.
          const key = characters.length - index;
          return /\d/.test(character)
            ? <span key={key} className="roll_digit"><i style={{ transform: `translateY(${Number(character) * -10}%)` }}>{"0123456789".split("").map((digit) => <b key={digit}>{digit}</b>)}</i></span>
            : <span key={`${key}${character}`}>{character}</span>;
        })}
      </span>
    </span>
  );
}
