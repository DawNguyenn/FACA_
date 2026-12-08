import os
import re
import sys
import pyodbc
from openpyxl import load_workbook
from dotenv import load_dotenv

MATERIAL_TYPES = [
    'HTCC', 'Sensor', 'IRCF', 'Actuator', 'Lens',
    'Flex', 'Stiffener', 'Shipping tray', 'Module cap'
]
MATERIAL_LOOKUP = {m.lower(): m for m in MATERIAL_TYPES}

# Danh sách mã Model connus (được dùng làm fallback khi không có tên sheet).
KNOWN_MODELS = ['PSM', 'PDX', 'ATW', 'BOS', 'CHS', 'CLO', 'RENO', 'SBN', 'SC_A']


def extract_model_from_code(val):
    """
    Tách prefix Model từ ConfigCode / BomRefCode.
    Ví dụ: 'PSM_C2001B' -> 'PSM', 'MBOM-ATW-C2-001' -> 'ATW', 'SC_A_C2001B' -> 'SC_A'.
    Trả về None nếu không khớp.
    """
    if not val:
        return None
    s = str(val).strip().upper()
    # Pattern 1: PREFIX_...
    m = __import__('re').match(r'^([A-Z][A-Z0-9]{1,10})_[A-Z0-9]', s)
    if m:
        return m.group(1)
    # Pattern 2: ...-MODEL-...
    m2 = __import__('re').search(r'(?:^|[-_])([A-Z][A-Z0-9]{1,10})(?:[-_]|$)', s)
    if m2:
        candidate = m2.group(1)
        if candidate in KNOWN_MODELS:
            return candidate
    # Pattern 3: chỗ nào đó chứa tên model conocidas
    for model in KNOWN_MODELS:
        if model in s:
            return model
    return None


def detect_model(config_name, config_code, bom_ref_code, source_file, sheet_name=None):
    """
    Tự động nhận diện Model (PSM, PDX, ATW...) từ:
      1. Tên sheet (Ưu tiên cao nhất: mỗi sheet = 1 model)
      2. ConfigCode / BomRefCode (tách prefix)
      3. Tên file nguồn
    Trả về mã Model hoặc None nếu không nhận diện được.
    """
    # Ưu tiên tên sheet
    if sheet_name:
        m = extract_model_from_code(sheet_name)
        if m:
            return m
        sheet_upper = str(sheet_name).strip().upper()
        for model in KNOWN_MODELS:
            if model in sheet_upper:
                return model

    # Sau đó thử từ ConfigCode / BomRefCode
    for val in (config_code, bom_ref_code, config_name):
        m = extract_model_from_code(val)
        if m:
            return m

    # Cuối cùng quét tên file nguồn
    text = ' '.join([
        clean_str(config_name) or '',
        clean_str(config_code) or '',
        clean_str(bom_ref_code) or '',
        clean_str(source_file) or '',
    ]).upper()
    for model in KNOWN_MODELS:
        if re.search(rf'\b{re.escape(model)}\b', text):
            return model
    return None

PART_NO_COLS = list(range(8, 17))
DESC_COLS = list(range(21, 30))    
PROCESS_START_COL = 33              

DATA_START_ROW = 3                  


def load_db_config():
    """Đọc cấu hình DB từ .env.local (ưu tiên) rồi .env."""
    load_dotenv(dotenv_path='.env.local', override=False)
    load_dotenv(dotenv_path='.env', override=False)

    raw_driver = os.getenv('DB_DRIVER', 'ODBC Driver 17 for SQL Server').strip()
    if raw_driver.startswith('{') and raw_driver.endswith('}'):
        raw_driver = raw_driver[1:-1]

    return {
        'driver': raw_driver,
        'server': os.getenv('DB_SERVER', 'DAWNGUYENN').strip(),
        'port': int(os.getenv('DB_PORT', '1433')),
        'database': os.getenv('DB_DATABASE', 'FACA_DB').strip(),
        'user': os.getenv('DB_USER', 'sa').strip(),
        'password': os.getenv('DB_PASSWORD', '123456'),
        'encrypt': os.getenv('DB_ENCRYPT', 'no').strip().lower() == 'yes',
        'trust_server_cert': os.getenv('DB_TRUST_SERVER_CERT', 'yes').strip().lower() == 'yes',
    }


def get_connection(cfg):
    conn_str = (
        f"DRIVER={{{cfg['driver']}}};"
        f"SERVER={cfg['server']},{cfg['port']};"
        f"DATABASE={cfg['database']};"
        f"UID={cfg['user']};"
        f"PWD={cfg['password']};"
        f"Encrypt={'yes' if cfg['encrypt'] else 'no'};"
        f"TrustServerCertificate={'yes' if cfg['trust_server_cert'] else 'no'};"
    )
    return pyodbc.connect(conn_str)


def clean_str(val):
    if val is None:
        return None
    s = str(val).strip()
    return s if s and s.lower() != 'none' else None


def clean_number(val):
    if val is None or val == '':
        return None
    try:
        return float(str(val).replace(',', '').strip())
    except (ValueError, AttributeError):
        return None


def normalize_material_type(raw_header, fallback_type):
    cleaned = clean_str(raw_header)
    if not cleaned:
        return fallback_type
    return MATERIAL_LOOKUP.get(cleaned.lower(), fallback_type)


def import_mbom_to_sql(excel_path):
    if not os.path.exists(excel_path):
        raise FileNotFoundError(f"Không tìm thấy file: {excel_path}")

    file_name = os.path.basename(excel_path)
    cfg = load_db_config()
    conn = get_connection(cfg)
    conn.autocommit = False
    cursor = conn.cursor()

    inserted_configs = 0
    inserted_items = 0
    inserted_procs = 0

    try:
        wb = load_workbook(excel_path, data_only=True)

        # Xoá dữ liệu cũ của file này trước khi import lại (idempotent)
        cursor.execute(
            "DELETE FROM dbo.MbomProcesses WHERE MbomId IN "
            "(SELECT MbomId FROM dbo.MbomConfigs WHERE SourceFile = ?)",
            (file_name,),
        )
        cursor.execute(
            "DELETE FROM dbo.MbomItems WHERE MbomId IN "
            "(SELECT MbomId FROM dbo.MbomConfigs WHERE SourceFile = ?)",
            (file_name,),
        )
        cursor.execute(
            "DELETE FROM dbo.MbomConfigs WHERE SourceFile = ?",
            (file_name,),
        )

        # Đọc TẤT CẢ sheet: mỗi sheet = 1 Model (vd: ATW, PDX, PSM, SC_A, SBN, CHS, CLO, RENO, BOS)
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            if ws.max_row < DATA_START_ROW:
                continue

            header_row = [
                clean_str(ws.cell(row=2, column=col).value)
                for col in range(1, ws.max_column + 1)
            ]

            for row_idx in range(DATA_START_ROW, ws.max_row + 1):
                row = [
                    ws.cell(row=row_idx, column=c).value
                    for c in range(1, ws.max_column + 1)
                ]

                config_name = clean_str(row[0])          
                flow = clean_str(row[1])                
                bom_ref_code = clean_str(row[2])         
                ze_code = clean_str(row[3])             
                packaging = clean_str(row[4])           
                config_code = clean_str(row[5])         
                apn = clean_str(row[6])                  
                main_input_qty = clean_number(row[7])    

                if not config_name and not config_code and not bom_ref_code:
                    continue

                final_config_code = config_code or config_name or f'CONFIG_ROW_{row_idx}'
                final_config_name = config_name or config_code or 'UNKNOWN'

                # Tự động nhận diện Model: ưu tiên tên sheet, rồi ConfigCode/BomRefCode, rồi tên file
                model_name = detect_model(
                    config_name, config_code, bom_ref_code, file_name, sheet_name=sheet_name
                )

                # 1. Insert cấu hình (lấy MbomId sinh tự động)
                cursor.execute(
                    """
                    INSERT INTO dbo.MbomConfigs (
                        ConfigName, Flow, BomRefCode, ZeCode, Packaging,
                        ConfigCode, Apn, MainInputQty, ModelName, SourceFile
                    )
                    OUTPUT INSERTED.MbomId
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        final_config_name, flow, bom_ref_code, ze_code, packaging,
                        final_config_code, apn, main_input_qty, model_name, file_name
                    ),
                )
                mbom_id = cursor.fetchone()[0]
                inserted_configs += 1

                # 2. Insert 9 vật tư: cột I..Q -> LgPartNo, cột V..AD -> MaterialDescription
                for k in range(len(MATERIAL_TYPES)):
                    p_col = PART_NO_COLS[k]
                    d_col = DESC_COLS[k]

                    raw_h = header_row[p_col] if p_col < len(header_row) else None
                    material_type = normalize_material_type(raw_h, MATERIAL_TYPES[k])
                    lg_part_no = clean_str(row[p_col]) if p_col < len(row) else None
                    mat_desc = clean_str(row[d_col]) if d_col < len(row) else None

                    if not mat_desc or not lg_part_no:
                        continue

                    cursor.execute(
                        """
                        INSERT INTO dbo.MbomItems (
                            MbomId, MaterialType, MaterialDescription, LgPartNo, ConfigName
                        )
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        (mbom_id, material_type, mat_desc, lg_part_no, final_config_name),
                    )
                    inserted_items += 1

                # 3. Insert Process (từ cột AH = index 33 trở đi)
                for c in range(PROCESS_START_COL, len(header_row)):
                    process_name = header_row[c] if c < len(header_row) else None
                    process_val = clean_str(row[c]) if c < len(row) else None
                    if process_name and process_val and process_val.upper() != 'N/A':
                        cursor.execute(
                            """
                            INSERT INTO dbo.MbomProcesses (MbomId, ProcessName, MaterialSpec)
                            VALUES (?, ?, ?)
                            """,
                            (mbom_id, process_name, process_val),
                        )
                        inserted_procs += 1

        conn.commit()
        print("Import MBOM thành công!")
        print(f"- File nguồn:                      {file_name}")
        print(f"- Số cấu hình (MbomConfigs):       {inserted_configs}")
        print(f"- Số dòng vật tư (MbomItems):      {inserted_items}")
        print(f"- Số dòng Process (MbomProcesses): {inserted_procs}")

    except Exception as ex:
        conn.rollback()
        print(f"Lỗi import MBOM (đã rollback): {ex}")
        raise
    finally:
        cursor.close()
        conn.close()


if __name__ == "__main__":
    target_path = sys.argv[1] if len(sys.argv) > 1 else r"D:\MBOM\MBOM.xlsx"
    import_mbom_to_sql(target_path)