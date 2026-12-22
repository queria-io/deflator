-- e_stat.cpi.price_indexes_by_item を読む。Queria の公開データセットの表をこのデータセットの raw とみなす。
-- 指数 (tab = 1) の総合と、生鮮食品・エネルギー・持家の帰属家賃を除く総合だけを、全国と市 (県庁所在市・政令市) で読む。
-- 地方と都市階級は読まない。市の area_code は CPI の独自のコード (13A01) なので、area_name の先頭の 5 桁の標準地域コードにする
SELECT
    CASE item_code
        WHEN '0001' THEN 'cpi'
        WHEN '0161' THEN 'cpi_core'
        WHEN '0178' THEN 'cpi_core_core'
        WHEN '0163' THEN 'cpi_ex_rent'
    END AS series,
    CASE WHEN area_code = '00000' THEN '00000' ELSE left(area_name, 5) END AS area,
    CASE WHEN area_code = '00000' THEN '全国' ELSE trim(substr(area_name, 7)) END AS area_name,
    CASE
        WHEN time_name LIKE '%年度' THEN 'fiscal_year'
        WHEN time_name LIKE '%月' THEN 'month'
        ELSE 'year'
    END AS frequency,
    CASE
        WHEN time_name LIKE '%年度' THEN 'FY' || regexp_extract(time_name, '^(\d{4})年度$', 1)
        WHEN time_name LIKE '%月' THEN
            regexp_extract(time_name, '^(\d{4})年', 1) || '-'
            || lpad(regexp_extract(time_name, '年(\d{1,2})月$', 1), 2, '0')
        ELSE regexp_extract(time_name, '^(\d{4})年$', 1)
    END AS period,
    value,
    'https://www.stat.go.jp/data/cpi/' AS source_url
FROM e_stat.cpi.price_indexes_by_item
WHERE tab = '1'
    AND item_code IN ('0001', '0161', '0178', '0163')
    AND (area_code = '00000' OR area_code SIMILAR TO '\d{2}A\d{2}')
    AND value IS NOT NULL
