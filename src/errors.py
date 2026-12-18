from fastapi import HTTPException
FILENONAME = HTTPException(status_code=400, detail="文件名不能为空")
FILENOTFOUND = HTTPException(status_code=404, detail="文件未找到")
FILEEMPTY = HTTPException(status_code=400, detail="上传的文件不能为空")
FILETOLARGE = HTTPException(status_code=413, detail="文件过大，最大支持 20MB")