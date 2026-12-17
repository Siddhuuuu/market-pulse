export function Footer() {
  return (
    <footer className="border-t border-border bg-surface mt-8">
      <div className="mx-auto max-w-[1440px] px-3 sm:px-5 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-[11px] text-muted">
        <div>
          <span className="font-mono font-semibold text-ink">MarketPulse India</span> · NSE/BSE data via public market feeds &amp; official NSE disclosures.
        </div>
        <div>
          Delayed / EOD figures · Educational &amp; analytical use only · Not SEBI-registered investment advice.
        </div>
      </div>
    </footer>
  );
}
