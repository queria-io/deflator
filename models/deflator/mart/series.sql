-- 系列と地域の一覧。系列の名前・基準・出典と、期の種類ごとの最初と最後の期。
-- /v1/series が返す。price_index と同じ stg から作る
WITH rows AS (
    SELECT * FROM {{ ref('stg_cpi') }}
    UNION ALL BY NAME
    SELECT * FROM {{ ref('stg_gdp_deflator') }}
),
names AS (
    SELECT * FROM (VALUES
        ('cpi', '消費者物価指数 総合', '2020年=100', '総務省 消費者物価指数'),
        ('cpi_core', '消費者物価指数 生鮮食品を除く総合', '2020年=100', '総務省 消費者物価指数'),
        ('cpi_core_core', '消費者物価指数 生鮮食品及びエネルギーを除く総合', '2020年=100', '総務省 消費者物価指数'),
        ('cpi_ex_rent', '消費者物価指数 持家の帰属家賃を除く総合', '2020年=100', '総務省 消費者物価指数'),
        ('gdp_deflator', 'GDP デフレーター（国内総生産（支出側）、原系列）', '2020暦年=100', '内閣府 国民経済計算'),
        ('consumption_deflator', '民間最終消費支出デフレーター（原系列）', '2020暦年=100', '内閣府 国民経済計算')
    ) AS t (series, series_name, base, source)
)
SELECT
    r.series,
    n.series_name,
    r.area,
    any_value(r.area_name) AS area_name,
    r.frequency,
    min(r.period) AS first_period,
    max(r.period) AS last_period,
    count(*) AS periods,
    n.base,
    n.source,
    any_value(r.source_url) AS source_url
FROM rows AS r
JOIN names AS n USING (series)
GROUP BY ALL
ORDER BY r.series, r.area, r.frequency
