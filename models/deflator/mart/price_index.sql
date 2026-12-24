-- 金額の換算に使う物価指数。1 行が 1 系列・1 地域・1 期。
-- Worker は、この表から系列と地域ごとに引けるように作った索引 (worker/sdb.config.ts) を読む
WITH rows AS (
    SELECT * FROM {{ ref('stg_cpi') }}
    UNION ALL BY NAME
    SELECT * FROM {{ ref('stg_gdp_deflator') }}
)
SELECT
    series,
    area,
    frequency,
    period,
    value,
    source_url
FROM rows
ORDER BY series, area, frequency, period
