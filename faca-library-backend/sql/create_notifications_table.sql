-- ============================================================================
-- create_notifications_table.sql
-- Bang luu tru he thong Thong bao (Notification System) cho FACTS:
--   - Luong Yeu cau cap lieu (NPI Material Request)
--   - Luong Yeu cau nhat mau Lab (Lab Picking Manager)
-- 100% Idempotent (chay lai nhieu lan khong loi).
-- ============================================================================

USE FACA_DB;
GO

SET NOCOUNT ON;
GO

IF OBJECT_ID(N'dbo.Notifications', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Notifications (
        NotificationId  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Notifications PRIMARY KEY,
        RecipientUserId INT               NOT NULL,
        SenderUserId    INT               NULL,
        Type            NVARCHAR(50)      NOT NULL,
        ReferenceType   NVARCHAR(50)      NOT NULL,
        ReferenceId     NVARCHAR(100)     NULL,
        Title           NVARCHAR(255)     NOT NULL,
        Message         NVARCHAR(500)     NOT NULL,
        IsRead          BIT               NOT NULL CONSTRAINT DF_Notifications_IsRead DEFAULT (0),
        CreatedAt       DATETIME2(0)      NOT NULL CONSTRAINT DF_Notifications_CreatedAt DEFAULT (GETDATE())
    );
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.Notifications')
      AND name = N'IX_Notifications_Recipient_Created'
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_Notifications_Recipient_Created
    ON dbo.Notifications (RecipientUserId, IsRead, CreatedAt DESC)
    INCLUDE (SenderUserId, Type, ReferenceType, ReferenceId, Title, Message);
END
GO
