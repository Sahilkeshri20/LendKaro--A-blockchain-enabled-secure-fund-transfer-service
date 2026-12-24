// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

contract MicroLendEscrow {
    enum LoanStatus {
        Open,
        Funded,
        Defaulted,
        Repaid,
        Cancelled
    }
    struct Loan {
        uint256 id;
        address payable borrower;
        address payable lender;
        uint256 amt;
        uint256 collateral;
        uint256 interestPercent;
        uint256 totalToRepay;
        uint256 amtRepaid;
        uint256 dueDate;
        uint256 durationDays;
        LoanStatus status;
    }
    uint256 public loanCount;
    uint256 public immutable gracePeriod;
    mapping(uint256 => Loan) public loans;
    mapping(address => uint256) public loansRepaid;
    mapping(address => uint256) public loansDefaulted;
    constructor(uint256 _gracePeriod) {
        gracePeriod = _gracePeriod;
    }
    event LoanRequested(
        uint256 indexed loanId,
        address indexed borrower,
        uint256 amt,
        uint256 collateral,
        uint256 totalToRepay,
        uint256 durationDays
    );
    event LoanFunded(
        uint256 indexed loanId,
        address indexed lender,
        uint256 dueDate
    );
    event LoanCancelled(uint256 indexed loanId, address indexed borrower);
    event RepaymentMade(
        uint256 indexed loanId,
        address indexed borrower,
        uint256 amtPaid,
        uint256 amtRepaid
    );
    event LoanRepaid(
        uint256 indexed loanId,
        address indexed borrower,
        address indexed lender
    );
    event LoanDefaulted(
        uint256 indexed loanId,
        address indexed borrower,
        address indexed lender,
        uint256 collateralClaimed
    );
    bool private locked;

    modifier nonReentrant() {
        require(!locked, "Reentrancy blocked");
        locked = true;
        _;
        locked = false;
    }
    function requestLoan(
        uint256 _amt,
        uint256 _interestPercent,
        uint256 _durationDays
    ) external payable {
        require(_amt > 0, "Amount must be greater than 0");
        require(_durationDays > 0 && _durationDays <= 365, "Invalid duration");
        require(msg.value > 0, "Collateral required");
        uint256 total = _amt + (_amt * _interestPercent) / 100;
        loanCount++;
        loans[loanCount] = Loan({
            id: loanCount,
            borrower: payable(msg.sender),
            lender: payable(address(0)),
            amt: _amt,
            collateral: msg.value,
            interestPercent: _interestPercent,
            totalToRepay: total,
            amtRepaid: 0,
            dueDate: 0,
            durationDays: _durationDays,
            status: LoanStatus.Open
        });
        emit LoanRequested(
            loanCount,
            msg.sender,
            _amt,
            msg.value,
            total,
            _durationDays
        );
    }

    function cancelLoan(uint256 _loanId) external nonReentrant {
        Loan storage loan = loans[_loanId];
        require(loan.id != 0, "Loan not found");
        require(msg.sender == loan.borrower, "Only borrower can cancel");
        require(loan.status == LoanStatus.Open, "Loan not open");
        uint256 refund = loan.collateral;
        loan.collateral = 0;
        loan.status = LoanStatus.Cancelled;
        (bool sent, ) = loan.borrower.call{value: refund}("");
        require(sent, "Refund failed");
        emit LoanCancelled(_loanId, msg.sender);
    }

    function fundLoan(uint256 _loanId) external payable nonReentrant {
        Loan storage loan = loans[_loanId];
        require(loan.id != 0, "Loan not found");
        require(loan.status == LoanStatus.Open, "Loan not open");
        require(msg.sender != loan.borrower, "Cannot fund own loan");
        require(msg.value == loan.amt, "Wrong ETH amount");
        loan.lender = payable(msg.sender);
        loan.status = LoanStatus.Funded;
        loan.dueDate = block.timestamp + (loan.durationDays * 1 days);
        (bool sent, ) = loan.borrower.call{value: msg.value}("");
        require(sent, "Transfer failed");
        emit LoanFunded(_loanId, msg.sender, loan.dueDate);
    }

    function repayLoan(uint256 _loanId) external payable nonReentrant {
        Loan storage loan = loans[_loanId];
        require(loan.id != 0, "Loan not found");
        require(loan.status == LoanStatus.Funded, "Loan not funded");
        require(msg.sender == loan.borrower, "Only borrower can repay");
        require(msg.value > 0, "Payment must be greater than 0");
        uint256 remaining = loan.totalToRepay - loan.amtRepaid;
        require(msg.value <= remaining, "Overpayment not allowed");
        loan.amtRepaid += msg.value;
        bool fullyRepaid = (loan.amtRepaid == loan.totalToRepay);
        uint256 collateralToReturn = 0;
        if (fullyRepaid) {
            collateralToReturn = loan.collateral;
            loan.collateral = 0;
            loan.status = LoanStatus.Repaid;
            loansRepaid[loan.borrower]++;
        }
        (bool sentToLender, ) = loan.lender.call{value: msg.value}("");
        require(sentToLender, "Payment to lender failed");
        emit RepaymentMade(_loanId, loan.borrower, msg.value, loan.amtRepaid);
        if (fullyRepaid) {
            (bool refundSent, ) = loan.borrower.call{value: collateralToReturn}(
                ""
            );
            require(refundSent, "Collateral refund failed");
            emit LoanRepaid(_loanId, loan.borrower, loan.lender);
        }
    }

    function claimCollateral(uint256 _loanId) external nonReentrant {
        Loan storage loan = loans[_loanId];
        require(loan.id != 0, "Loan not found");
        require(loan.status == LoanStatus.Funded, "Loan not funded");
        require(msg.sender == loan.lender, "Only lender can claim");
        require(
            block.timestamp > loan.dueDate + gracePeriod,
            "Grace period not over"
        );
        uint256 collateralToClaim = loan.collateral;
        loan.collateral = 0;
        loan.status = LoanStatus.Defaulted;
        loansDefaulted[loan.borrower]++;
        (bool sent, ) = loan.lender.call{value: collateralToClaim}("");
        require(sent, "Collateral claim failed");
        emit LoanDefaulted(
            _loanId,
            loan.borrower,
            loan.lender,
            collateralToClaim
        );
    }
    function getRemainingAmount(
        uint256 _loanId
    ) external view returns (uint256) {
        Loan storage loan = loans[_loanId];
        if (loan.id == 0 || loan.status != LoanStatus.Funded) return 0;
        return loan.totalToRepay - loan.amtRepaid;
    }
    function isLoanDefaultable(uint256 _loanId) external view returns (bool) {
        Loan storage loan = loans[_loanId];
        return (loan.id != 0 &&
            loan.status == LoanStatus.Funded &&
            block.timestamp > loan.dueDate + gracePeriod);
    }
    function getReputation(
        address _user
    ) external view returns (uint256 repaid, uint256 defaulted) {
        return (loansRepaid[_user], loansDefaulted[_user]);
    }
}
