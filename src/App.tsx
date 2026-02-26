import { useState, useRef, useEffect } from 'react';
import Papa from 'papaparse'; // CSVパース用ライブラリ
import './App.css';

/**
 * 全角の数字・英字・スペースを半角に変換するユーティリティ
 */
const toHalfWidth = (str: string) => {
  return str.replace(/[Ａ-Ｚａ-ｚ０-９]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xFEE0))
            .replace(/　/g, ' '); 
};

/**
 * 様々な日付・時刻の記述を SQL 標準の YYYY-MM-DD HH:MM:SS 形式に整える
 */
const normalizeDateString = (str: string) => {
  let normalized = toHalfWidth(str);
  
  // 正規表現の第1引数（マッチした全文）は使わないため `_` とすることで
  // TypeScript の「未使用変数エラー（ts6133）」を回避しています。
  normalized = normalized.replace(/(\d{4})年(\d{1,2})月(\d{1,2})日?/g, (_, y, m, d) => {
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  });
  normalized = normalized.replace(/(\d{4})\/(\d{1,2})\/(\d{1,2})/g, (_, y, m, d) => {
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  });
  normalized = normalized.replace(/(\d{1,2})時(\d{1,2})分(?:(\d{1,2})秒?)?/g, (_, h, m, s) => {
      return `${h.padStart(2, '0')}:${m.padStart(2, '0')}:${(s || '00').padStart(2, '0')}`;
  });
  
  return normalized.trim();
};

// 日付やタイムスタンプを判定するためのパターン
const isDatePattern = /^\d{4}-\d{2}-\d{2}$/;
const isTimestampPattern = /^\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}(:\d{2})?(?:\.\d+)?$/;

/**
 * パースされたデータから、選択されたDBの種類に応じた INSERT 文を組み立てる
 */
const generateSQL = (tableName: string, parsedData: any[], dbType: string) => {
  if (!parsedData || parsedData.length === 0) return "";

  const columns = Object.keys(parsedData[0]);
  const columnsString = columns.join(', ');

  const valuesArray = parsedData.map(row => {
      const formattedValues = columns.map(col => {
          const val = row[col];
          
          // 空データや未定義は SQL の NULL に変換
          if (val === null || val === undefined || val === '') return 'NULL';
          // 数値と真偽値はクォートなしで出力
          if (typeof val === 'number') return val;
          if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';

          if (typeof val === 'string') {
              const normalizedStr = normalizeDateString(val);

              // タイムスタンプ形式の判定と変換（Oracleの場合は専用関数を適用）
              if (isTimestampPattern.test(normalizedStr)) {
                  const finalStr = normalizedStr.length <= 16 ? `${normalizedStr}:00` : normalizedStr;
                  if (dbType === 'oracle') {
                      return `TO_TIMESTAMP('${finalStr}', 'YYYY-MM-DD HH24:MI:SS')`;
                  }
                  return `'${finalStr}'`;
              }

              // 日付形式の判定と変換
              if (isDatePattern.test(normalizedStr)) {
                  if (dbType === 'oracle') {
                      return `TO_DATE('${normalizedStr}', 'YYYY-MM-DD')`;
                  }
                  return `'${normalizedStr}'`;
              }

              // 通常の文字列はシングルクォートをエスケープして囲む
              const escapedStr = val.replace(/'/g, "''");
              return `'${escapedStr}'`;
          }
          return `'${String(val)}'`;
      });
      return `(${formattedValues.join(', ')})`;
  });

  // 各DBのバルクインサート構文の違いを反映
  if (dbType === 'oracle') {
      let sql = 'INSERT ALL\n';
      valuesArray.forEach(val => {
          sql += `  INTO ${tableName} (${columnsString}) VALUES ${val}\n`;
      });
      sql += 'SELECT 1 FROM DUAL;';
      return sql;
  } else if (dbType === 'sqlserver') {
      const chunkSize = 1000; // SQL Server の制限に合わせて1000行ごとに分割
      let sql = '';
      for (let i = 0; i < valuesArray.length; i += chunkSize) {
          const chunk = valuesArray.slice(i, i + chunkSize);
          sql += `INSERT INTO ${tableName} (${columnsString})\nVALUES\n  ${chunk.join(',\n  ')};\n\n`;
      }
      return sql.trim();
  } else {
      return `INSERT INTO ${tableName} (${columnsString})\nVALUES\n  ${valuesArray.join(',\n  ')};`;
  }
};

function App() {
  // --- ステート管理 ---
  const [tableName, setTableName] = useState('');
  const [dbType, setDbType] = useState('mysql');
  const [csvInput, setCsvInput] = useState('');
  const [sqlResult, setSqlResult] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  // コピー待機状態を管理するフラグ
  const [isPendingCopy, setIsPendingCopy] = useState(false);

  const resultTextareaRef = useRef<HTMLTextAreaElement>(null);

  /**
   * クリップボードへのコピーを実行する共通関数
   */
  const executeCopy = async (text: string, silent = false) => {
    if (!text) return;
    
    // 1. まずはモダンな API でのコピーを試みる（変数から直接コピーできるため確実）
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        if (!silent) alert('全文をコピーしました！');
        return;
      } catch (err) {
        console.error('Clipboard API 失敗:', err);
      }
    }

    // 2. フォールバック：古いブラウザや非HTTPS環境向け（DOMを選択してコピー）
    if (resultTextareaRef.current) {
      resultTextareaRef.current.select();
      try {
        document.execCommand('copy');
        if (!silent) alert('全文をコピーしました！');
      } catch (err) {
        console.error('execCommand 失敗:', err);
      }
      window.getSelection()?.removeAllRanges();
    }
  };

  /**
   * useEffect で sqlResult の更新とコピーフラグを監視
   * ステートが更新され、DOM に反映された後に確実にコピーを実行する仕組み
   */
  useEffect(() => {
    if (isPendingCopy && sqlResult) {
      executeCopy(sqlResult, true); // 自動コピー時はアラートを出さない
      setIsPendingCopy(false);
    }
  }, [sqlResult, isPendingCopy]);

  /**
   * 変換処理
   */
  const handleConvert = () => {
    if (!tableName.trim()) {
      setErrorMessage('エラー：テーブル名が入力されていません');
      return;
    }

    // CSV の解析設定
    const result = Papa.parse(csvInput, {
      header: true,
      dynamicTyping: true,
      skipEmptyLines: true,
      transformHeader: (header) => header.trim(),
      transform: (value) => typeof value === 'string' ? value.trim() : value
    });

    if (result.errors.length > 0) {
      setErrorMessage(`エラー：CSVの形式が正しくありません (${result.errors[0].message})`);
      return;
    }

    if (!result.data || result.data.length === 0) {
      setErrorMessage('エラー：変換するCSVデータがありません');
      return;
    }

    setErrorMessage('');

    if (result.data) {
      const generatedSql = generateSQL(tableName.trim(), result.data, dbType);
      setSqlResult(generatedSql);
      // SQLが生成された後、useEffect でコピーを実行させるためのフラグを立てる
      setIsPendingCopy(true);
    }
  };

  return (
    <>
      <header>
        <div className="table-name-container">
          <label htmlFor="tableNameInput">テーブル名</label>
          <input
            type="text"
            id="tableNameInput"
            placeholder="users_table"
            value={tableName}
            onChange={(e) => setTableName(e.target.value)}
          />
        </div>

        <div className="db-select-container">
          <select id="dbSelect" value={dbType} onChange={(e) => setDbType(e.target.value)}>
            <option value="mysql">MySQL / PostgreSQL / SQLite</option>
            <option value="sqlserver">SQL Server (1000行分割)</option>
            <option value="oracle">Oracle (INSERT ALL & TO_DATE対応)</option>
          </select>
        </div>

        <div className="error-container" style={{ display: errorMessage ? 'flex' : 'none' }}>
          <div className="error-message">{errorMessage}</div>
        </div>
      </header>

      <main>
        <div className="editor-pane">
          <div className="pane-header">CSV / TSV をペーストしてください</div>
          <textarea
            name="csv"
            placeholder={`id, name, created_at\n1, 田中, 2026年2月26日 15時30分\n2, 鈴木, 2026/02/26`}
            value={csvInput}
            onChange={(e) => setCsvInput(e.target.value)}
          ></textarea>
        </div>

        <div className="action-center">
          <button className="btn-convert" onClick={handleConvert}>変換 ⬇</button>
        </div>

        <div className="editor-pane">
          <div className="pane-header">
            INSERT文
            <button className="btn-copy" onClick={() => executeCopy(sqlResult)}>コピー</button>
          </div>
          <textarea
            name="result"
            readOnly
            id="resultTextarea"
            ref={resultTextareaRef}
            placeholder="INSERT INTO users_table (id, name, created_at) VALUES (1, '田中', '2026-02-26 15:30:00');"
            value={sqlResult}
          ></textarea>
        </div>
      </main>
    </>
  );
}

export default App;
