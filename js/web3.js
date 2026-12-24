let signer = null;
let provider;
async function connectWallet() {

    try {
        if (window.ethereum == null) {

            window.LendKaro?.showToast("Please install MetaMask to connect", "error");
            return null;
        } else {
            provider = new ethers.BrowserProvider(window.ethereum);
            signer = await provider.getSigner();
            let address = await signer.getAddress();
            let network = await provider.getNetwork();
            if (network.chainId !== 11155111n) {
                window.LendKaro?.showToast("Please switch MetaMask to Sepolia Testnet", "warn"); return null;
            }
            let balance = await provider.getBalance(address);
            let balanceEth = ethers.formatEther(balance);
            const walletData = { address, balanceEth, chainId: network.chainId };
            console.log(walletData);
            window.LendKaro?.showToast("Wallet connected!");
            return walletData;
        }
    }
    catch (err) {
        if (err.code === "ACTION_REJECTED" || err.code === 4001) {
            window.LendKaro?.showToast("Wallet connection cancelled", "warn");
        } else {
            window.LendKaro?.showToast("Wallet connection failed", "error");
        }
    }
}