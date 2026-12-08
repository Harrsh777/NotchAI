# Upload Guide - NotchAI Installer

## ✅ What's Built

Your installer is ready:
- **File**: `apps/desktop/release/NotchAI Setup 0.1.0.exe`
- **Theme**: Premium dark crimson UI ✨
- **Logo**: Your new glowing "N" logo
- **Status**: Unsigned (users will see SmartScreen warning)

---

## 🔧 Fix AWS Credentials

The current AWS credentials are **invalid/expired**. Here's how to fix it:

### Option 1: Use AWS SSO (Recommended)
```bash
aws sso login
```

### Option 2: Set Credentials Manually
```bash
aws configure
```
Enter your:
- AWS Access Key ID
- AWS Secret Access Key  
- Region: `us-east-1`

### Option 3: Use Environment Variables
```powershell
# In PowerShell
$env:AWS_ACCESS_KEY_ID="your-key"
$env:AWS_SECRET_ACCESS_KEY="your-secret"
$env:AWS_REGION="us-east-1"
```

---

## 📤 Upload the Installer

Once credentials are fixed, run:

```bash
node infra/upload-installer.mjs
```

This will:
1. ✅ Find your installer
2. ✅ Get your S3 bucket name from CloudFormation
3. ✅ Upload to `s3://your-bucket/downloads/`
4. ✅ Make it publicly accessible
5. ✅ Give you the download URL

---

## 🌐 Update Website

After upload, the script will show you the download URL like:
```
https://your-bucket.s3.us-east-1.amazonaws.com/downloads/NotchAI Setup 0.1.0.exe
```

### Update Your Website:

1. Set the download URL:
```bash
export NEXT_PUBLIC_DOWNLOAD_URL="https://..."
```

2. Rebuild and deploy website:
```bash
node infra/deploy-site.mjs
```

---

## 🔄 Alternative: Manual Upload

If you prefer to upload manually:

1. Open **AWS Console** → **S3**
2. Find bucket (probably `notchai-prod-site-...`)
3. Create folder: `downloads/`
4. Upload: `apps/desktop/release/NotchAI Setup 0.1.0.exe`
5. Make file **public**
6. Copy the **Object URL**
7. Update website with that URL

---

## 🎯 Quick Start (Full Flow)

```bash
# 1. Fix credentials
aws configure

# 2. Upload installer
node infra/upload-installer.mjs

# 3. Update website with download URL (from step 2 output)
export NEXT_PUBLIC_DOWNLOAD_URL="https://your-url"
node infra/deploy-site.mjs
```

---

## ✨ What Users Will Get

When users download and install:
- 🎨 **Premium dark UI** with crimson theme
- 💎 **Sophisticated gradients** and glows
- 🪟 **Burgundy backgrounds** throughout
- ✨ **Your new logo** as app icon
- 🎯 **Apple-inspired** onboarding tour

---

## 🔐 Code Signing (Optional)

To remove SmartScreen warnings, add code signing:

### Azure Trusted Signing (~$10/month):
```bash
export AZURE_TENANT_ID="..."
export AZURE_CLIENT_ID="..."
export AZURE_CLIENT_SECRET="..."
export AZURE_SIGN_ENDPOINT="..."
export AZURE_SIGN_ACCOUNT="..."
export AZURE_SIGN_PROFILE="..."

npm run dist -w apps/desktop
```

Then re-upload the signed installer.

---

## 🐛 Troubleshooting

**"Cannot find module upload-installer.mjs"**
- ✅ Fixed! Script is now created

**"AWS credentials invalid"**
- Run `aws configure` with valid credentials
- Or use `aws sso login`

**"AccessDenied to S3"**
- Your AWS user needs S3 permissions
- Check IAM policy includes `s3:PutObject`

**"No such stack: notchai-prod-site"**
- Deploy infrastructure first: `node infra/deploy.mjs`
- Or set bucket manually: `NOTCH_BUCKET=your-bucket node infra/upload-installer.mjs`

---

Need help? Check AWS CloudFormation console for stack outputs.
