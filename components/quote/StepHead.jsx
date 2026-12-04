// Numbered heading for each step of the quote builder.
export default function StepHead({ n, title, sub, children }) {
  return (
    <div className="qstep">
      <span className="qstep-n" aria-hidden="true">{n}</span>
      <div className="grow">
        <h2>{title}</h2>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </div>
  );
}
