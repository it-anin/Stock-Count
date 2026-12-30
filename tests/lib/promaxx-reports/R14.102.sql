-- SQL ต้นฉบับของรายงาน R14.102 คัดจากไฟล์ .REP ของ ProMaxx (datawindow d_14102_k25681202 · ปรับแค่ช่องว่าง)
SELECT TRANS.TRANDATE ,TRANDETAILITEM.EXPIREDATE,'' AS CF_EXPIREDATE_TEXT,   ''AS CF_TRANDATE,
            BRANCH.SYSBRANCHID AS CF_SYSBRANCHID,
            BRANCH.NAME AS CF_BNAME,
            TRANS.SYSWAREHOUSEID AS CF_SYSWAREHOUSEID,
            WAREHOUSE.NAME AS CF_WAREHOUSE_NAME,
            ITEMS.SYSITEMID AS CF_SYSITEMID,
            ITEMS.ITEMID AS CF_ITEMID,
            ITEMS.ITEMNAME AS CF_ITEMNAME,
            TRANDETAILITEM.LOTNO AS CF_LOTNO,
            TRANDETAILITEM.PRICE   AS CF_PRICE,
            (   SELECT UNITNAME.UNITNAME
                FROM ITEMUNIT,UNITNAME
                WHERE  UNITNAME.SYSUNITID = ITEMUNIT.SYSUNITID
                AND       ITEMUNIT.SYSITEMID = ITEMS.SYSITEMID
                AND     ITEMUNIT.MULTIPLE =1
            )    AS CF_UNITNAME,
                    (   SELECT SUM (D.BASEQUANTITY * V.FSTOCKMAIN)
                FROM TRANS H,
                         TRANDETAILITEM D,
                          VOUCHER V
                WHERE   ( H.SYSVOUCHERID = V.SYSVOUCHERID) AND
                            ( H.SYSTRANNO = D.SYSTRANNO) AND
                            ( H.FTaxInvoiceReplacement = 0 ) AND
                            ( H.FVoidTaxInvoice = 0 ) AND
                            ( V.FSTOCKMAIN <> 0) AND
                            ( D.FPROCESS = 1) AND
                            ( H.FCANCEL = 0 ) AND
                            ( H.FAPPROVE = 1 ) and
                            ( D.SYSITEMID = ITEMS.SYSITEMID ) AND
                            ( H.SYSBRANCHID = BRANCH.SYSBRANCHID)   AND
                            ( H.SYSWAREHOUSEID = TRANS.SYSWAREHOUSEID)  AND
                            ( D.LOTNO = TRANDETAILITEM.LOTNO )  AND
                            ( D.EXPIREDATE = TRANDETAILITEM.EXPIREDATE)
            )   AS CF_QUANTITY,
                (CASE ITEMS.FONEPRICEALLBRANCH WHEN 1 THEN
            (   SELECT IP.PRICE
                FROM ITEMPRICELEVEL  IP
                WHERE   ( IP.SYSITEMID = ITEMS.SYSITEMID ) AND
                            ( IP.LEVELNO = 0 ) AND
                            ( IP.SYSUNITID = (      SELECT max( IU.SYSUNITID  )
                                                                            FROM ITEMUNIT  IU
                                                                            WHERE   ( IU.SYSITEMID = ITEMS.SYSITEMID ) AND
                                                                                        ( IU.MULTIPLE = 1 )
                                                                        )
                            )
            )
            WHEN 0 THEN
            (   SELECT IPOB.PRICE
                FROM ITEMPRICELEVELONBRANCH  IPOB
                WHERE   ( IPOB.SYSBRANCHID = ( SELECT COMPANY.WORKSYSBRANCHID FROM COMPANY)) AND
                            ( IPOB.SYSITEMID = ITEMS.SYSITEMID ) AND
                            ( IPOB.LEVELNO = 0 ) AND
                            ( IPOB.SYSUNITID = (    SELECT max( IU.SYSUNITID  )
                                                                            FROM ITEMUNIT  IU
                                                                            WHERE   ( IU.SYSITEMID = ITEMS.SYSITEMID ) AND
                                                                                        ( IU.MULTIPLE = 1 )
                                                                        )
                            )
            )
            END
        )   AS CF_ITEMPRICELEVEL_PRICE,
            ITEMS.SYSITEMGROUPL1ID AS CF_SYSITEMGROUPL1ID,
            ITEMS.SYSITEMGROUPL2ID AS CF_SYSITEMGROUPL2ID,
            ITEMS.SYSITEMGROUPL3ID AS CF_SYSITEMGROUPL3ID,
            ITEMS.SYSITEMGROUPL4ID AS CF_SYSITEMGROUPL4ID,
            ITEMS.SYSITEMGROUPL5ID AS CF_SYSITEMGROUPL5ID,
            (   SELECT ITEMGROUPL1.GROUPNAME
                FROM ITEMGROUPL1
                WHERE ITEMGROUPL1.SYSITEMGROUPL1ID = ITEMS.SYSITEMGROUPL1ID
            )   AS CF_ITEMGROUPL1_GROUPNAME,
            (   SELECT ITEMGROUPL2.GROUPNAME
                FROM ITEMGROUPL2
                WHERE ITEMGROUPL2.SYSITEMGROUPL1ID = ITEMS.SYSITEMGROUPL1ID
                and ITEMGROUPL2.SYSITEMGROUPL2ID = ITEMS.SYSITEMGROUPL2ID
            )   AS CF_ITEMGROUPL2_GROUPNAME,
            (   SELECT ITEMGROUPL3.GROUPNAME
                FROM ITEMGROUPL3
                WHERE ITEMGROUPL3.SYSITEMGROUPL1ID = ITEMS.SYSITEMGROUPL1ID
                and ITEMGROUPL3.SYSITEMGROUPL2ID = ITEMS.SYSITEMGROUPL2ID
                and ITEMGROUPL3.SYSITEMGROUPL3ID = ITEMS.SYSITEMGROUPL3ID
            )   AS CF_ITEMGROUPL3_GROUPNAME,
            (    SELECT ITEMGROUPL4.GROUPNAME
                FROM ITEMGROUPL4
                WHERE ITEMGROUPL4.SYSITEMGROUPL1ID = ITEMS.SYSITEMGROUPL1ID
                and ITEMGROUPL4.SYSITEMGROUPL2ID = ITEMS.SYSITEMGROUPL2ID
                and ITEMGROUPL4.SYSITEMGROUPL3ID = ITEMS.SYSITEMGROUPL3ID
                and ITEMGROUPL4.SYSITEMGROUPL4ID = ITEMS.SYSITEMGROUPL4ID
            )   AS CF_ITEMGROUPL4_GROUPNAME,
            (   SELECT ITEMGROUPL5.GROUPNAME
                FROM ITEMGROUPL5
                WHERE ITEMGROUPL5.SYSITEMGROUPL1ID = ITEMS.SYSITEMGROUPL1ID
                and ITEMGROUPL5.SYSITEMGROUPL2ID = ITEMS.SYSITEMGROUPL2ID
                and ITEMGROUPL5.SYSITEMGROUPL3ID = ITEMS.SYSITEMGROUPL3ID
                and ITEMGROUPL5.SYSITEMGROUPL4ID = ITEMS.SYSITEMGROUPL4ID
                and ITEMGROUPL5.SYSITEMGROUPL5ID = ITEMS.SYSITEMGROUPL5ID
            )    AS CF_ITEMGROUPL5_GROUPNAME,
            (   SELECT COMPANY.NAME
                FROM COMPANY
            )   AS CF_COMPANY
FROM TRANS ,
        TRANDETAILITEM ,
        VOUCHER ,
        ITEMS,
        BRANCH,
        WAREHOUSE
WHERE
        (TRANS.SYSVOUCHERID = VOUCHER.SYSVOUCHERID) AND
        (TRANS.SYSTRANNO = TRANDETAILITEM.SYSTRANNO) AND
        ( ITEMS.SYSITEMID = TRANDETAILITEM.SYSITEMID) AND
        ( BRANCH.SYSBRANCHID = TRANS.SYSBRANCHID) AND
        ( WAREHOUSE.SYSWAREHOUSEID = TRANS.SYSWAREHOUSEID) AND
        ( WAREHOUSE.SYSBRANCHID = TRANS.SYSBRANCHID) AND
        ( VOUCHER.FSTOCKMAIN =1) AND
        ( TRANDETAILITEM.FPROCESS = 1) AND
        ( TRANS.FCANCEL = 0 ) AND
        ( TRANS.FAPPROVE = 1 ) and
        ( TRANDETAILITEM.LOTNO <> '') AND
        ( ITEMS.FUSED = 1) AND
        ( TRANDETAILITEM.EXPIREDATE IS NOT NULL )
<filter>AND!<warehouse><date><item><lotno></filter>
