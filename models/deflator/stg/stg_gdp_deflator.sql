-- cao.national_accounts.gdp_expenditure_quarterly を読む。Queria の公開データセットの表をこのデータセットの raw とみなす。
-- 国内総生産 (支出側) と民間最終消費支出のデフレーターの原系列を、暦年・年度・四半期で読む
SELECT
    CASE item
        WHEN '国内総生産(支出側)' THEN 'gdp_deflator'
        WHEN '民間最終消費支出' THEN 'consumption_deflator'
    END AS series,
    '00000' AS area,
    '全国' AS area_name,
    CASE frequency WHEN 'calendar_year' THEN 'year' ELSE frequency END AS frequency,
    CASE frequency
        WHEN 'calendar_year' THEN year::VARCHAR
        WHEN 'fiscal_year' THEN 'FY' || year
        WHEN 'quarter' THEN year || 'Q' || quarter
    END AS period,
    value,
    'https://www.esri.cao.go.jp/jp/sna/menu.html' AS source_url
FROM cao.national_accounts.gdp_expenditure_quarterly
WHERE measure = 'deflator'
    AND adjustment = 'original'
    AND item_level = 1
    AND item IN ('国内総生産(支出側)', '民間最終消費支出')
    AND value IS NOT NULL
