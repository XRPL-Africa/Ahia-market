-- RLUSD payments: widen currency columns (5-letter code) and allow the new currency + payment method.
-- Requires MySQL 8.0.19+ (ALTER ... DROP CONSTRAINT) or MariaDB 10.2.1+.
-- 'XRP' stays valid so balances and payouts from earlier XRP orders keep working.

ALTER TABLE orders DROP CONSTRAINT chk_orders_pay_cur;
ALTER TABLE orders MODIFY payment_currency VARCHAR(8) NOT NULL;
ALTER TABLE orders ADD CONSTRAINT chk_orders_pay_cur CHECK (payment_currency IN ('NGN','CAD','XRP','RLUSD'));
ALTER TABLE orders MODIFY payment_method ENUM('paystack','card','xrp','rlusd') NOT NULL;

ALTER TABLE seller_orders MODIFY settle_currency VARCHAR(8) NOT NULL;
ALTER TABLE payments MODIFY currency VARCHAR(8) NOT NULL;

ALTER TABLE ledger_entries DROP CONSTRAINT chk_le_currency;
ALTER TABLE ledger_entries MODIFY currency VARCHAR(8) NOT NULL;
ALTER TABLE ledger_entries ADD CONSTRAINT chk_le_currency CHECK (currency IN ('NGN','CAD','XRP','RLUSD'));

ALTER TABLE payouts MODIFY currency VARCHAR(8) NOT NULL;

ALTER TABLE payout_accounts DROP CONSTRAINT chk_pa_currency;
ALTER TABLE payout_accounts MODIFY currency VARCHAR(8) NOT NULL;
ALTER TABLE payout_accounts ADD CONSTRAINT chk_pa_currency CHECK (currency IN ('NGN','CAD','XRP','RLUSD'));

-- RLUSD is a stablecoin, so the price quote can safely live much longer than an XRP quote (15 minutes).
INSERT INTO platform_settings (`key`, `value`) VALUES ('rlusd_quote_ttl_seconds', '900')
  ON DUPLICATE KEY UPDATE `value` = `value`;
